import mongoose from 'mongoose';

export const REPORT_REASONS = ['harassment', 'sexual_content', 'spam', 'threat', 'other'];

const reportSchema = new mongoose.Schema(
  {
    reporterId: {
      type: String,
      required: true,
      index: true,
    },
    reportedId: {
      type: String,
      required: true,
      index: true,
    },
    chatType: {
      type: String,
      enum: ['random', 'friend'],
      required: true,
    },
    chatSessionId: {
      type: String,
      default: '',
      index: true,
    },
    reason: {
      type: String,
      enum: REPORT_REASONS,
      required: true,
    },
    note: {
      type: String,
      default: '',
      maxlength: 500,
    },
    voiceWasActive: {
      type: Boolean,
      default: false,
    },
    status: {
      type: String,
      enum: ['open', 'resolved', 'dismissed'],
      default: 'open',
      index: true,
    },
    resolutionNote: {
      type: String,
      default: '',
      maxlength: 500,
    },
    resolvedAt: {
      type: Date,
      default: null,
    },
    evidenceExpiresAt: {
      type: Date,
      required: true,
    },
  },
  {
    timestamps: true,
    versionKey: false,
  }
);

reportSchema.index({ status: 1, createdAt: -1 });
reportSchema.index({ reporterId: 1, chatSessionId: 1 });

export const Report = mongoose.models.Report || mongoose.model('Report', reportSchema);
