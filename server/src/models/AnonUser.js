import mongoose from 'mongoose';

const anonUserSchema = new mongoose.Schema(
  {
    anonId: {
      type: String,
      required: true,
      unique: true,
      index: true,
    },
    gateVerified: {
      type: Boolean,
      default: false,
    },
    gatePassedCount: {
      type: Number,
      default: 0,
      min: 0,
    },
    gateVerifiedAt: {
      type: Date,
      default: null,
    },
    ageConfirmed: {
      type: Boolean,
      default: false,
    },
    banned: {
      type: Boolean,
      default: false,
      index: true,
    },
    banReason: {
      type: String,
      default: '',
      maxlength: 300,
    },
    bannedAt: {
      type: Date,
      default: null,
    },
    moderationStrikes: {
      type: Number,
      default: 0,
      min: 0,
    },
    restrictedUntil: {
      type: Date,
      default: null,
    },
    firstVisitDate: {
      type: String,
      default: null,
    },
    lastVisitDate: {
      type: String,
      default: null,
    },
    lastVisitWeek: {
      type: String,
      default: null,
    },
    lastVisitMonth: {
      type: String,
      default: null,
    },
    lastSeenAt: {
      type: Date,
      default: Date.now,
      index: true,
    },
  },
  {
    timestamps: true,
    versionKey: false,
  }
);

anonUserSchema.index({ banned: 1, bannedAt: -1 });

export const AnonUser = mongoose.models.AnonUser || mongoose.model('AnonUser', anonUserSchema);
