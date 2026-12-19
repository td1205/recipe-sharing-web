const crypto = require('crypto');
const bcrypt = require('bcrypt');
const userModel = require('../repositories/userRepository');
const otpRepository = require('../repositories/otpRepository');

async function login(username, password) {
  //Tìm user thông qua username trước, nếu không tìm thấy thì tìm qua email
  let users = await userModel.getUserByUsername(username);
  let user = users[0];

  if (!user) {
    users = await userModel.getUserByEmail(username);
    user = users[0];
  }
  /*
  -Chống TIMING ATTACK: dựa vào thời gian phản hồi để phán đoán thông tin nhập vào có đúng hay không
  -Chống user enumeration: cùng một thông báo cho cả "không tồn tại" và "sai mật khẩu".
  ==>Đưa ra 1 khối lượng công việc tương đương, 1 thông báo mơ hồ cho cả khi có hay k tồn tại user
  */
  const DUMMY_HASH =
    '$2b$10$CwTycUXWue0Thq9StjUM0uJ8DsAMd4xM8/Dh.z/1F9Qk/ZO8GkZPy';
  if (!user) {
    await bcrypt.compare(password, DUMMY_HASH);
    return {
      success: false,
      error: 'Tài khoản hoặc mật khẩu không chính xác!',
    };
  }

  const isMatch = await bcrypt.compare(password, user.password);
  if (!isMatch) {
    return {
      success: false,
      error: 'Tài khoản hoặc mật khẩu không chính xác!',
    };
  }

  // Chỉ báo khóa SAU khi mật khẩu đúng, tránh dò ra email tồn tại mà không cần mật khẩu
  if (user.is_banned) {
    return {
      success: false,
      banned: true,
      error: 'Tài khoản của bạn đã bị khóa. Vui lòng liên hệ quản trị viên.',
    };
  }
  return { success: true, user: user };
}

//Tạo mã OTP
async function createOtp(email) {
  const recentCount = await otpRepository.countRecentOTPs(email, 10);
  //Nếu yêu cầu gửi quá 3 lần thì trả về lỗi
  if (recentCount >= 3) {
    throw Object.assign(
      new Error(
        'Bạn đã yêu cầu gửi mã quá nhiều lần. Vui lòng thử lại sau 10 phút.',
      ),
      { status: 429 },
    );
  }

  const otp = String(crypto.randomInt(100000, 1000000));
  await otpRepository.createOTP(email, otp);
  return otp;
}

async function verifyOtp(email, rawOtp) {
  return await otpRepository.consumeOTP(email, rawOtp);
}

module.exports = {
  login,
  createOtp,
  verifyOtp,
};
