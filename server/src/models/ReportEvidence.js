import mongoose from 'mongoose';

const evidenceMessageSchema = new mongoose.Schema(
  {
    senderRole: {
      type: String,
      enum: ['reporter', 'reported'],
      required: true,
    },
    text: {
      type: String,
      required: true,
      maxlength: 1000,
    },
    sentAt: {
      type: Date,
      required: true,
    },
  },
  { _id: false }
);

const reportEvidenceSchema = new mongoose.Schema(
  {
    reportId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Report',
      required: true,
      unique: true,
    },
    messages: {
      type: [evidenceMessageSchema],
      default: [],
      validate: {
        validator: (arr) => arr.length <= 20,
        message: 'Evidence is limited to the last 20 messages.',
      },
    },
    expiresAt: {
      type: Date,
      required: true,
    },
  },
  {
    timestamps: true,
    versionKey: false,
  }
);

// MongoDB TTL index: automatically deletes report evidence after 30 days
reportEvidenceSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export const EVIDENCE_RETENTION_DAYS = 30;
export const ReportEvidence =
  mongoose.models.ReportEvidence || mongoose.model('ReportEvidence', reportEvidenceSchema);
