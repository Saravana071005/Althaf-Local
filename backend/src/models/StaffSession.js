import mongoose from 'mongoose';

const staffSessionSchema = new mongoose.Schema(
  {
    sessionKey: {
      type: String,
      required: true,
      unique: true,
      trim: true,
    },
    user: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    adminId: {
      type: String,
      required: true,
      trim: true,
    },
    role: {
      type: String,
      default: 'ADMIN',
      trim: true,
    },
    displayName: {
      type: String,
      default: '',
      trim: true,
      maxlength: 60,
    },
    isConfigured: {
      type: Boolean,
      default: false,
    },
    expiresAt: {
      type: Date,
      required: true,
      index: { expires: 0 },
    },
  },
  { timestamps: true }
);

staffSessionSchema.index({ user: 1, updatedAt: -1 });

export const StaffSession =
  mongoose.models.StaffSession || mongoose.model('StaffSession', staffSessionSchema);
