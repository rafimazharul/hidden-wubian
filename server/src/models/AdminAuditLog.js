import mongoose from 'mongoose';

const adminAuditLogSchema = new mongoose.Schema(
  {
    action: {
      type: String,
      required: true,
      maxlength: 80,
      index: true,
    },
    targetId: {
      type: String,
      default: '',
      maxlength: 120,
    },
    details: {
      type: String,
      default: '',
      maxlength: 500,
    },
    createdAt: {
      type: Date,
      default: Date.now,
      index: true,
    },
  },
  {
    versionKey: false,
  }
);

export const AdminAuditLog =
  mongoose.models.AdminAuditLog || mongoose.model('AdminAuditLog', adminAuditLogSchema);
