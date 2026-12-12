import mongoose from 'mongoose';

const serviceSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: true,
      trim: true,
      minlength: 1,
      maxlength: 100,
    },
    url: {
      type: String,
      required: true,
      trim: true,
      maxlength: 2048,
    },
    intervalSec: {
      type: Number,
      required: true,
      min: 10,
      max: 3600,
    },
    timeoutMs: {
      type: Number,
      required: true,
      min: 100,
    },
    expectedStatus: {
      type: Number,
      required: true,
      default: 200,
      min: 100,
      max: 599,
    },
    state: {
      type: String,
      enum: ['unknown', 'healthy', 'failing', 'down'],
      default: 'unknown',
      required: true,
    },
    failStreak: {
      type: Number,
      default: 0,
      min: 0,
      required: true,
    },
    successStreak: {
      type: Number,
      default: 0,
      min: 0,
      required: true,
    },
    failureStart: {
      type: Date,
      default: null,
    },
    failureFirstError: {
      type: String,
      default: null,
    },
    nextCheckAt: {
      type: Date,
      required: true,
      default: () => new Date(),
    },
    lastCheckedAt: {
      type: Date,
      default: null,
    },
    lastLatencyMs: {
      type: Number,
      default: null,
    },
    lastErrorType: {
      type: String,
      default: null,
    },
  },
  {
    timestamps: true,
  },
);

serviceSchema.index({ nextCheckAt: 1 });

export const Service = mongoose.models.Service || mongoose.model('Service', serviceSchema);
