const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const proxyquire = require('proxyquire').noCallThru();

function sha256(value) {
  return crypto.createHash('sha256').update(String(value)).digest('hex');
}

// Case 1: createOTP - happy path, kiểm tra thứ tự, hash, mốc +5 phút và purpose/rawOtp số
test('createOTP: hủy OTP cũ trước khi tạo OTP mới dạng SHA-256 với mốc +5 phút', async () => {
  const callOrder = [];
  let invalidatedArgs = null;
  let createdData = null;

  const mockPrisma = {
    users: {
      findUnique: async () => ({ id: 42 }),
    },
    user_otps: {
      updateMany: async (args) => {
        callOrder.push('updateMany');
        invalidatedArgs = args;
        return { count: 1 };
      },
      create: async ({ data }) => {
        callOrder.push('create');
        createdData = data;
        return { id: 1, ...data };
      },
    },
  };

  const repo = proxyquire('../repositories/otpRepository', {
    '../config/prisma': mockPrisma,
  });

  const before = Date.now();
  const result = await repo.createOTP('user@example.com', 123456, 'email_verify');
  const after = Date.now();

  assert.equal(result.id, 1);
  assert.deepEqual(callOrder, ['updateMany', 'create']);
  assert.deepEqual(invalidatedArgs.where, {
    user_id: 42,
    purpose: 'email_verify',
    used_at: null,
  });
  assert.ok(invalidatedArgs.data.used_at instanceof Date);
  assert.ok(
    invalidatedArgs.data.used_at.getTime() >= before &&
      invalidatedArgs.data.used_at.getTime() <= after,
  );

  assert.equal(createdData.user_id, 42);
  assert.equal(createdData.purpose, 'email_verify');
  assert.equal(createdData.code_hash, sha256('123456'));
  assert.ok(
    createdData.expires_at.getTime() >= before + 5 * 60 * 1000 &&
      createdData.expires_at.getTime() <= after + 5 * 60 * 1000,
  );
});

// Case 2: createOTP - email không tồn tại -> trả về null, không gọi updateMany/create
test('createOTP: khi email không tồn tại, trả về null và không ghi DB', async () => {
  const mockPrisma = {
    users: {
      findUnique: async () => null,
    },
    user_otps: {
      updateMany: async () => {
        throw new Error('Không được gọi updateMany khi user không tồn tại');
      },
      create: async () => {
        throw new Error('Không được gọi create khi user không tồn tại');
      },
    },
  };

  const repo = proxyquire('../repositories/otpRepository', {
    '../config/prisma': mockPrisma,
  });

  const result = await repo.createOTP('missing@example.com', '123456');
  assert.equal(result, null);
});

// Case 3: consumeOTP - email không tồn tại hoặc không có mã còn hạn
test('consumeOTP: trả về false khi email không tồn tại hoặc không có mã còn hạn', async () => {
  const repoNoUser = proxyquire('../repositories/otpRepository', {
    '../config/prisma': {
      users: { findUnique: async () => null },
    },
  });
  assert.equal(await repoNoUser.consumeOTP('missing@example.com', '123456'), false);

  const repoNoRecord = proxyquire('../repositories/otpRepository', {
    '../config/prisma': {
      users: { findUnique: async () => ({ id: 42 }) },
      user_otps: { findFirst: async () => null },
    },
  });
  assert.equal(await repoNoRecord.consumeOTP('user@example.com', '123456'), false);
});

// Case 4: consumeOTP - nhập đúng mã (và kiểm tra tham số findFirst + update)
test('consumeOTP: nhập đúng mã hợp lệ thì trả về true và đánh dấu đã dùng', async () => {
  let findFirstArgs = null;
  let updateArgs = null;

  const mockPrisma = {
    users: {
      findUnique: async () => ({ id: 42 }),
    },
    user_otps: {
      findFirst: async (args) => {
        findFirstArgs = args;
        return { id: 10, code_hash: sha256('123456'), attempts: 0 };
      },
      update: async (args) => {
        updateArgs = args;
        return { id: 10, ...args.data };
      },
    },
  };

  const repo = proxyquire('../repositories/otpRepository', {
    '../config/prisma': mockPrisma,
  });

  const before = Date.now();
  const ok = await repo.consumeOTP('user@example.com', '123456');
  const after = Date.now();

  assert.equal(ok, true);
  assert.equal(findFirstArgs.where.user_id, 42);
  assert.equal(findFirstArgs.where.purpose, 'password_reset');
  assert.equal(findFirstArgs.where.used_at, null);
  assert.ok(
    findFirstArgs.where.expires_at.gt.getTime() >= before &&
      findFirstArgs.where.expires_at.gt.getTime() <= after,
  );
  assert.deepEqual(findFirstArgs.orderBy, { created_at: 'desc' });

  assert.deepEqual(updateArgs.where, { id: 10 });
  assert.ok(
    updateArgs.data.used_at.getTime() >= before &&
      updateArgs.data.used_at.getTime() <= after,
  );
});

// Case 5: consumeOTP - nhập sai mã (kể cả cận biên attempts: 4 vẫn cho thử và tăng lên 5)
test('consumeOTP: nhập sai mã ở attempts = 4 vẫn trả về false và tăng attempts', async () => {
  let updateArgs = null;

  const mockPrisma = {
    users: {
      findUnique: async () => ({ id: 42 }),
    },
    user_otps: {
      findFirst: async () => ({
        id: 10,
        code_hash: sha256('123456'),
        attempts: 4,
      }),
      update: async (args) => {
        updateArgs = args;
        return { id: 10, ...args.data };
      },
    },
  };

  const repo = proxyquire('../repositories/otpRepository', {
    '../config/prisma': mockPrisma,
  });

  const ok = await repo.consumeOTP('user@example.com', '000000');

  assert.equal(ok, false);
  assert.deepEqual(updateArgs, {
    where: { id: 10 },
    data: { attempts: { increment: 1 } },
  });
});

// Case 6: consumeOTP - đã sai >= 5 lần thì chặn dù nhập đúng mã
test('consumeOTP: đã sai >= 5 lần thì trả về false dù nhập đúng mã', async () => {
  let updateCalled = false;

  const mockPrisma = {
    users: {
      findUnique: async () => ({ id: 42 }),
    },
    user_otps: {
      findFirst: async () => ({
        id: 10,
        code_hash: sha256('123456'),
        attempts: 5,
      }),
      update: async () => {
        updateCalled = true;
      },
    },
  };

  const repo = proxyquire('../repositories/otpRepository', {
    '../config/prisma': mockPrisma,
  });

  const ok = await repo.consumeOTP('user@example.com', '123456');

  assert.equal(ok, false);
  assert.equal(updateCalled, false);
});

// Case 7: countRecentOTPs - kiểm tra mặc định 10 phút và mốc created_at.gte
test('countRecentOTPs: mặc định 10 phút khi bỏ trống minutes và đếm đúng theo email', async () => {
  let capturedWhere = null;

  const mockPrisma = {
    user_otps: {
      count: async ({ where }) => {
        capturedWhere = where;
        return 2;
      },
    },
  };

  const repo = proxyquire('../repositories/otpRepository', {
    '../config/prisma': mockPrisma,
  });

  const before = Date.now();
  const count = await repo.countRecentOTPs('user@example.com');
  const after = Date.now();

  assert.equal(count, 2);
  assert.equal(capturedWhere.users.email, 'user@example.com');
  assert.ok(
    capturedWhere.created_at.gte.getTime() >= before - 10 * 60 * 1000 &&
      capturedWhere.created_at.gte.getTime() <= after - 10 * 60 * 1000,
  );
});

// Case 8: deleteExpiredOTPs - xóa các mã hết hạn quá 24 giờ và trả về kết quả
test('deleteExpiredOTPs: xóa OTP hết hạn quá 24 giờ và trả về kết quả từ DB', async () => {
  let capturedWhere = null;

  const mockPrisma = {
    user_otps: {
      deleteMany: async ({ where }) => {
        capturedWhere = where;
        return { count: 3 };
      },
    },
  };

  const repo = proxyquire('../repositories/otpRepository', {
    '../config/prisma': mockPrisma,
  });

  const before = Date.now();
  const result = await repo.deleteExpiredOTPs();
  const after = Date.now();

  assert.deepEqual(result, { count: 3 });
  assert.ok(
    capturedWhere.expires_at.lt.getTime() >= before - 24 * 60 * 60 * 1000 &&
      capturedWhere.expires_at.lt.getTime() <= after - 24 * 60 * 60 * 1000,
  );
});

// Case 9: authService.createOtp - dưới giới hạn 3 lần
test('authService.createOtp: tạo mã 6 chữ số khi số lần gửi < 3', async () => {
  let checkedEmail = null;
  let savedEmail = null;
  let savedOtp = null;

  const authService = proxyquire('../services/authService', {
    '../repositories/userRepository': {},
    '../repositories/otpRepository': {
      countRecentOTPs: async (email) => {
        checkedEmail = email;
        return 2;
      },
      createOTP: async (email, otp) => {
        savedEmail = email;
        savedOtp = otp;
      },
    },
  });

  const otp = await authService.createOtp('user@example.com');

  assert.equal(checkedEmail, 'user@example.com');
  assert.match(otp, /^\d{6}$/);
  assert.equal(savedEmail, 'user@example.com');
  assert.equal(savedOtp, otp);
});

// Case 10: authService.createOtp - vượt giới hạn 3 lần trong 10 phút
test('authService.createOtp: ném lỗi 429 khi đã gửi >= 3 lần trong 10 phút', async () => {
  const authService = proxyquire('../services/authService', {
    '../repositories/userRepository': {},
    '../repositories/otpRepository': {
      countRecentOTPs: async () => 3,
      createOTP: async () => {
        throw new Error('Không được phép gọi createOTP khi vượt giới hạn');
      },
    },
  });

  await assert.rejects(
    () => authService.createOtp('user@example.com'),
    (err) => err.status === 429,
  );
});

// Case 11: authService.verifyOtp - chuyển tiếp kết quả từ otpRepository
test('authService.verifyOtp: trả về kết quả từ otpRepository.consumeOTP', async () => {
  const authService = proxyquire('../services/authService', {
    '../repositories/userRepository': {},
    '../repositories/otpRepository': {
      consumeOTP: async (email, rawOtp) =>
        email === 'user@example.com' && rawOtp === '123456',
    },
  });

  assert.equal(await authService.verifyOtp('user@example.com', '123456'), true);
  assert.equal(await authService.verifyOtp('user@example.com', '000000'), false);
});
