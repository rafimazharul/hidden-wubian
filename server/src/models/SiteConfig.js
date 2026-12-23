import mongoose from 'mongoose';

const campusQuestionItemSchema = new mongoose.Schema(
  {
    prompt: {
      type: String,
      required: true,
      trim: true,
      maxlength: 240,
    },
    options: {
      type: [String],
      default: [],
    },
    answerHash: {
      type: String,
      required: true,
    },
  },
  { _id: false }
);

const siteConfigSchema = new mongoose.Schema(
  {
    _id: {
      type: String,
      default: 'global',
    },
    campusQuestion: {
      type: String,
      required: true,
      trim: true,
      maxlength: 240,
    },
    campusAnswerHash: {
      type: String,
      required: true,
    },
    campusQuestions: {
      type: [campusQuestionItemSchema],
      default: [],
    },
    maintenanceMode: {
      type: Boolean,
      default: false,
    },
    maintenanceMessage: {
      type: String,
      default: 'Hidden WUBian is under brief maintenance. Please check back soon.',
      maxlength: 300,
    },
    announcement: {
      type: String,
      default: '',
      maxlength: 300,
    },
    voiceEnabled: {
      type: Boolean,
      default: true,
    },
    blockedWords: {
      en: { type: [String], default: [] },
      bn: { type: [String], default: [] },
      banglish: { type: [String], default: [] },
    },
    blockedWordsSeeded: {
      type: Boolean,
      default: false,
    },
  },
  {
    timestamps: true,
    versionKey: false,
  }
);

export const SiteConfig = mongoose.models.SiteConfig || mongoose.model('SiteConfig', siteConfigSchema);
