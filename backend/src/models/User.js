import bcrypt from 'bcryptjs';
import mongoose from 'mongoose';

export function normalizeUserRole(role) {
  if (role === 'OWNER' || role === 'ADMIN') return 'ADMIN';
  if (role === 'CHEF') return 'CHEF';
  if (role === 'WAITER') return 'WAITER';
  return role || 'STAFF';
}

export function normalizeUserIdKey(rawId) {
  return String(rawId || '').trim().toLowerCase();
}

function escapeRegex(value) {
  return String(value || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function isBcryptHash(value) {
  return typeof value === 'string' && /^\$2[aby]\$\d{2}\$.{53}$/.test(value);
}

export async function hashUserPassword(rawPassword) {
  const plain = String(rawPassword || '');
  if (!plain || plain.length < 6) {
    throw Object.assign(new Error('Password must be at least 6 characters.'), { statusCode: 400 });
  }
  if (isBcryptHash(plain)) {
    throw Object.assign(new Error('Password must be plain text, not an existing hash.'), {
      statusCode: 400,
    });
  }
  return bcrypt.hash(plain, 10);
}

export async function verifyUserPassword(rawPassword, storedHash) {
  if (!rawPassword || typeof storedHash !== 'string' || !storedHash.startsWith('$2')) {
    return false;
  }
  return bcrypt.compare(String(rawPassword), storedHash);
}

const userSchema = new mongoose.Schema(
  {
    adminId: {
      type: String,
      required: true,
      unique: true,
      trim: true,
    },
    normalizedId: {
      type: String,
      trim: true,
      lowercase: true,
      unique: true,
      sparse: true,
    },
    name: {
      type: String,
      required: true,
      trim: true,
    },
    role: {
      type: String,
      enum: ['ADMIN', 'CHEF', 'WAITER', 'OWNER', 'STAFF'],
      default: 'ADMIN',
    },
    passwordHash: {
      type: String,
      required: true,
    },
    isActive: {
      type: Boolean,
      default: true,
    },
    createdBy: {
      type: String,
      default: '',
      trim: true,
    },
  },
  {
    timestamps: true,
    toJSON: {
      transform(_doc, ret) {
        delete ret.passwordHash;
        return ret;
      },
    },
  }
);

userSchema.pre('validate', function syncNormalizedId(next) {
  if (this.adminId) {
    this.adminId = String(this.adminId).trim();
    this.normalizedId = normalizeUserIdKey(this.adminId);
  }
  next();
});

export const User = mongoose.models.User || mongoose.model('User', userSchema);

export async function findUserByLoginId(
  rawId,
  { select = null, session = null, lean = false } = {}
) {
  const cleanId = String(rawId || '').trim();
  if (!cleanId) return null;

  const runQuery = (filter) => {
    let q = User.findOne(filter);
    if (select) q = q.select(select);
    if (session) q = q.session(session);
    if (lean) q = q.lean();
    return q;
  };

  // Prefer exact case match first if legacy mixed-case accounts exist, then fall back to case-insensitive match
  const exact = await runQuery({ adminId: cleanId });
  if (exact) return exact;

  const normalizedKey = normalizeUserIdKey(cleanId);
  const ciRegex = new RegExp(`^${escapeRegex(cleanId)}$`, 'i');
  return runQuery({
    $or: [{ normalizedId: normalizedKey }, { adminId: ciRegex }],
  });
}
