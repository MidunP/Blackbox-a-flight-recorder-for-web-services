import mongoose from 'mongoose';

const THIRTY_DAYS_SECONDS = 30 * 24 * 60 * 60;

const checkSchema = new mongoose.Schema({
  serviceId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Service',
    required: true,
  },
  at: {
    type: Date,
    required: true,
  },
  ok: {
    type: Boolean,
    required: true,
  },
  statusCode: {
    type: Number,
    default: null,
  },
  latencyMs: {
    type: Number,
    required: true,
    min: 0,
  },
  errorType: {
    type: String,
    default: null,
  },
});

checkSchema.index({ serviceId: 1, at: 1 });
checkSchema.index({ at: 1 }, { expireAfterSeconds: THIRTY_DAYS_SECONDS });

export const Check = mongoose.models.Check || mongoose.model('Check', checkSchema);
