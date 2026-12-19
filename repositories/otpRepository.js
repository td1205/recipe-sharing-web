const crypto = require('crypto');
const prisma = require('../config/prisma');

//Mã hóa OTP trả về dạng string hex
function hashOTP(rawOTP) {
  const hash = crypto.createHash('sha256');
  /*
Dùng string vì hàm hash.update() chỉ nhận dữ liệu dạng string hoặc buffer(nó chỉ là 2 dạng biểu diễn dữ liệu)
1.csdl lưu đang dùng varchar
2.string dễ truyền tải hơn, ít rủi ro hơn buffer 
3.buffer k so sánh === được, nếu muốn so sánh thì gọi hàm phức tạp hơn 
4.có thể kiểm tra bằng mắt thường
*/
  hash.update(String(rawOTP));
  //chuyển sang hex vì dữ liệu thô ban đầu là nhị phân dễ lẫn các kí tự đặc biệt
  return hash.digest('hex');
}

//Tạo OTP mới dùng cho cả quên mật khẩu
async function createOTP(email, rawOtp, purpose = 'password_reset') {
  //Tìm bảng user dựa trên email
  const user = await prisma.users.findUnique({
    where: { email },
    select: { id: true },
  });
  if (!user) return null;

  // Vô hiệu hóa các otp cũ để trong 1 thời điểm chỉ có 1 otp hợp lệ
  await prisma.user_otps.updateMany({
    where: { user_id: user.id, purpose, used_at: null },
    data: { used_at: new Date() },
  });

  return await prisma.user_otps.create({
    data: {
      user_id: user.id,
      purpose,
      code_hash: hashOTP(rawOtp),
      expires_at: new Date(Date.now() + 5 * 60 * 1000), // Hết hạn sau 5 phút
    },
  });
}

//Kiểm tra xem trong 1 khoảng thời gian có bao nhiêu lần nhập và trả về false hoặc true
async function consumeOTP(email, rawOtp, purpose = 'password_reset') {
  const user = await prisma.users.findUnique({
    where: { email },
    select: { id: true },
  });
  if (!user) return false;

  const record = await prisma.user_otps.findFirst({
    where: {
      user_id: user.id,
      purpose: purpose,
      used_at: null,
      //Phải lấy code vẫn còn hạn
      expires_at: { gt: new Date() },
    },
    orderBy: { created_at: 'desc' },
  });

  // Không có mã hợp lệ hoặc đã nhập sai quá 5 lần
  if (!record || record.attempts >= 5) {
    return false;
  }

  // Sai mã -> tăng bộ đếm nhập sai
  if (hashOTP(rawOtp) !== record.code_hash) {
    await prisma.user_otps.update({
      where: { id: record.id },
      data: { attempts: { increment: 1 } },
    });
    return false;
  }

  // Đúng mã -> đánh dấu thời điểm đã sử dụng
  await prisma.user_otps.update({
    where: { id: record.id },
    data: { used_at: new Date() },
  });

  return true;
}

// Hỗ trợ chống spam tức Rate Limit: đếm số lần yêu cầu mã trong X phút gần nhất
async function countRecentOTPs(email, minutes = 10) {
    //Đây là X phút
  const since = new Date(Date.now() - minutes * 60 * 1000);
    return await prisma.user_otps.count({
      where: {
        users: { email },
        created_at: { gte: since },
      },
    });
}

// Dọn dẹp các mã đã hết hạn quá 24 giờ
async function deleteExpiredOTPs() {
  const cutoff = new Date(Date.now() - 24 * 60 * 60 * 1000);
  return await prisma.user_otps.deleteMany({
    where: { expires_at: { lt: cutoff } },
  });
}

module.exports = {
  createOTP,
  consumeOTP,
  countRecentOTPs,
  deleteExpiredOTPs,
};
