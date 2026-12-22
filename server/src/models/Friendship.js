import mongoose from 'mongoose';

const friendshipSchema = new mongoose.Schema(
  {
    pairKey: {
      type: String,
      required: true,
      unique: true,
    },
    userA: {
      type: String,
      required: true,
      index: true,
    },
    userB: {
      type: String,
      required: true,
      index: true,
    },
    status: {
      type: String,
      enum: ['pending', 'accepted'],
      default: 'pending',
      index: true,
    },
    requestedBy: {
      type: String,
      required: true,
    },
    acceptedAt: {
      type: Date,
      default: null,
    },
    nicknameByA: {
      type: String,
      default: '',
      maxlength: 30,
      trim: true,
    },
    renamedByA: {
      type: Boolean,
      default: false,
    },
    nicknameByB: {
      type: String,
      default: '',
      maxlength: 30,
      trim: true,
    },
    renamedByB: {
      type: Boolean,
      default: false,
    },
  },
  {
    timestamps: true,
    versionKey: false,
  }
);

friendshipSchema.index({ status: 1, userA: 1 });
friendshipSchema.index({ status: 1, userB: 1 });

friendshipSchema.statics.makePair = function makePair(id1, id2) {
  const [userA, userB] = id1 < id2 ? [id1, id2] : [id2, id1];
  return { userA, userB, pairKey: `${userA}:${userB}` };
};

export const Friendship =
  mongoose.models.Friendship || mongoose.model('Friendship', friendshipSchema);
