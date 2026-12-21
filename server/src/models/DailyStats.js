import mongoose from 'mongoose';

const dailyStatsSchema = new mongoose.Schema(
  {
    date: {
      type: String,
      required: true,
      unique: true,
      match: /^\d{4}-\d{2}-\d{2}$/,
    },
    visits: { type: Number, default: 0, min: 0 },
    pageViews: { type: Number, default: 0, min: 0 },
    uniqueVisitors: { type: Number, default: 0, min: 0 },
    newVisitors: { type: Number, default: 0, min: 0 },
    returningVisitors: { type: Number, default: 0, min: 0 },
    chatsStarted: { type: Number, default: 0, min: 0 },
    randomChats: { type: Number, default: 0, min: 0 },
    friendChats: { type: Number, default: 0, min: 0 },
    reportsCreated: { type: Number, default: 0, min: 0 },
    friendshipsCreated: { type: Number, default: 0, min: 0 },
  },
  {
    timestamps: true,
    versionKey: false,
  }
);

export const DailyStats =
  mongoose.models.DailyStats || mongoose.model('DailyStats', dailyStatsSchema);
