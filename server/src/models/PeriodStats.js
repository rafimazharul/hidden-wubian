import mongoose from 'mongoose';

const periodStatsSchema = new mongoose.Schema(
  {
    periodKey: {
      type: String,
      required: true,
      unique: true,
    },
    periodType: {
      type: String,
      enum: ['week', 'month'],
      required: true,
      index: true,
    },
    visits: { type: Number, default: 0, min: 0 },
    pageViews: { type: Number, default: 0, min: 0 },
    uniqueVisitors: { type: Number, default: 0, min: 0 },
    newVisitors: { type: Number, default: 0, min: 0 },
    returningVisitors: { type: Number, default: 0, min: 0 },
    chatsStarted: { type: Number, default: 0, min: 0 },
  },
  {
    timestamps: true,
    versionKey: false,
  }
);

periodStatsSchema.index({ periodType: 1, periodKey: -1 });

export const PeriodStats =
  mongoose.models.PeriodStats || mongoose.model('PeriodStats', periodStatsSchema);
