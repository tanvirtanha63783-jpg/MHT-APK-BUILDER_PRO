// All account logic: registration, login, profile, password hashing and password reset.
// Users are stored in Firestore under users/{sha256 of the email}, so each email exists only once.
const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { db } = require('./db');
const config = require('./config');
const { AppError } = require('./errors');

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const BCRYPT_ROUNDS = 12;
const RESET_TTL_MS = 30 * 60 * 1000; // reset codes expire after 30 minutes
const ALREADY_EXISTS = 6; // Firestore error code for "document already exists"

// Used when the email does not exist, so login takes the same time either way.
const DUMMY_HASH = bcrypt.hashSync('timing-protection-dummy', BCRYPT_ROUNDS);

const users = () => db.collection('users');

function normalizeEmail(email) {
  return typeof email === 'string' ? email.trim().toLowerCase() : '';
}

function validateNewPassword(password) {
  if (typeof password !== 'string' || password.length < 8 || password.length > 128) {
    throw new AppError(400, 'Password must be 8 to 128 characters long.');
  }
}

function hashToken(token) {
  return crypto.createHash('sha256').update(token).digest('hex');
}

function userIdForEmail(email) {
  return hashToken(email);
}

function signSession(user) {
  return jwt.sign({ sub: user.id, email: user.email }, config.JWT_SECRET, {
    expiresIn: config.JWT_EXPIRES_IN,
  });
}

function toDateValue(value) {
  if (!value) return null;
  if (typeof value.toDate === 'function') return value.toDate();
  return value instanceof Date ? value : null;
}

async function register({ email, password, fullName }) {
  const cleanEmail = normalizeEmail(email);
  if (!EMAIL_RE.test(cleanEmail) || cleanEmail.length > 120) {
    throw new AppError(400, 'Please enter a valid email address.');
  }
  validateNewPassword(password);

  const name = typeof fullName === 'string' && fullName.trim() ? fullName.trim().slice(0, 60) : 'Developer';
  const id = userIdForEmail(cleanEmail);
  const passwordHash = await bcrypt.hash(password, BCRYPT_ROUNDS);

  try {
    // create() fails if the document already exists, so two sign-ups cannot share one email
    await users().doc(id).create({
      email: cleanEmail,
      passwordHash,
      fullName: name,
      resetTokenHash: null,
      resetExpires: null,
      createdAt: new Date(),
    });
  } catch (err) {
    if (err.code === ALREADY_EXISTS) throw new AppError(409, 'An account with this email already exists.');
    throw err;
  }

  const user = { id, email: cleanEmail, fullName: name };
  return { token: signSession(user), user };
}

async function login({ email, password }) {
  const cleanEmail = normalizeEmail(email);
  const id = userIdForEmail(cleanEmail);
  const snap = cleanEmail ? await users().doc(id).get() : null;
  const data = snap && snap.exists ? snap.data() : null;

  const passwordOk = await bcrypt.compare(
    typeof password === 'string' ? password : '',
    data ? data.passwordHash : DUMMY_HASH
  );
  if (!data || !passwordOk) throw new AppError(401, 'Invalid email or password.');

  const user = { id, email: data.email, fullName: data.fullName };
  return { token: signSession(user), user };
}

async function getProfile(userId) {
  const snap = await users().doc(String(userId)).get();
  if (!snap.exists) throw new AppError(404, 'User not found.');
  const data = snap.data();
  return { id: snap.id, email: data.email, fullName: data.fullName };
}

// Always returns the same message, so people cannot discover which emails are registered.
async function requestPasswordReset(email) {
  const cleanEmail = normalizeEmail(email);
  if (cleanEmail) {
    const ref = users().doc(userIdForEmail(cleanEmail));
    const snap = await ref.get();
    if (snap.exists) {
      const token = crypto.randomBytes(32).toString('hex');
      await ref.update({
        resetTokenHash: hashToken(token),
        resetExpires: new Date(Date.now() + RESET_TTL_MS),
      });
      deliverResetCode(cleanEmail, token);
    }
  }
  return { message: 'If an account exists for this email, a reset code has been sent.' };
}

// No email provider is configured in this starter. Connect SMTP / SendGrid / Resend here.
function deliverResetCode(email, token) {
  if (config.LOG_RESET_CODES) {
    console.log(`[dev] Password reset code for ${email}: ${token}`);
  }
}

async function resetPassword({ token, password }) {
  const invalid = new AppError(400, 'Invalid or expired reset code.');
  if (typeof token !== 'string' || token.trim().length !== 64) throw invalid;
  validateNewPassword(password);

  const snap = await users().where('resetTokenHash', '==', hashToken(token.trim())).limit(1).get();
  if (snap.empty) throw invalid;
  const doc = snap.docs[0];
  const expires = toDateValue(doc.data().resetExpires);
  if (!expires || expires.getTime() <= Date.now()) throw invalid;

  const passwordHash = await bcrypt.hash(password, BCRYPT_ROUNDS);
  await doc.ref.update({ passwordHash, resetTokenHash: null, resetExpires: null });
  return { message: 'Your password has been updated. Please log in.' };
}

module.exports = {
  register,
  login,
  getProfile,
  signSession,
  requestPasswordReset,
  resetPassword,
};
