import mongoose from 'mongoose';

export const FEEDBACK_CATEGORIES = ['general', 'bug', 'feature', 'ui'];
export const FEEDBACK_STATUSES = ['new', 'read', 'resolved'];

const feedbackSchema = new mongoose.Schema(
  {
    anonId: {
      type: String,
      required: true,
      index: true,
    },
    category: {
      type: String,
      enum: FEEDBACK_CATEGORIES,
      default: 'general',
    },
    message: {
      type: String,
      required: true,
      trim: true,
      maxlength: 1000,
    },
    page: {
      type: String,
      default: '',
      trim: true,
      maxlength: 80,
    },
    status: {
      type: String,
      enum: FEEDBACK_STATUSES,
      default: 'new',
      index: true,
    },
  },
  { timestamps: true }
);

feedbackSchema.index({ status: 1, createdAt: -1 });
feedbackSchema.index({ createdAt: -1 });

export const Feedback = mongoose.models.Feedback || mongoose.model('Feedback', feedbackSchema);
