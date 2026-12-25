import mongoose from 'mongoose';

const counterSchema = new mongoose.Schema(
  {
    _id: {
      type: String,
      required: true,
      trim: true,
    },
    seq: {
      type: Number,
      default: 0,
      min: 0,
    },
    prefix: {
      type: String,
      default: '',
      trim: true,
    },
  },
  { timestamps: true }
);

export const Counter = mongoose.models.Counter || mongoose.model('Counter', counterSchema);
