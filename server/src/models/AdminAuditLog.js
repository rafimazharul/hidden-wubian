import mongoose from 'mongoose';

export const AUDIT_LOG_RETENTION_DAYS = 180;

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
    },
  },
  {
    versionKey: false,
  }
);

// Automatically expire audit logs after 180 days to protect MongoDB Atlas M0 512 MB storage
adminAuditLogSchema.index(
  { createdAt: 1 },
  { expireAfterSeconds: AUDIT_LOG_RETENTION_DAYS * 24 * 60 * 60 }
);

export const AdminAuditLog =
  mongoose.models.AdminAuditLog || mongoose.model('AdminAuditLog', adminAuditLogSchema);
