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
  },
  {
    timestamps: true,
    versionKey: false,
  }
);

friendshipSchema.statics.makePair = function makePair(id1, id2) {
  const [userA, userB] = id1 < id2 ? [id1, id2] : [id2, id1];
  return { userA, userB, pairKey: `${userA}:${userB}` };
};

export const Friendship =
  mongoose.models.Friendship || mongoose.model('Friendship', friendshipSchema);
