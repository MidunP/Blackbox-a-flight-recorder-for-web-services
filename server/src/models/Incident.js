import mongoose from 'mongoose';

const incidentSchema = new mongoose.Schema(
  {
    serviceId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Service',
      required: true,
    },
    status: {
      type: String,
      enum: ['open', 'resolved'],
      required: true,
      default: 'open',
    },
    startedAt: {
      type: Date,
      required: true,
    },
    detectedAt: {
      type: Date,
      required: true,
    },
    resolvedAt: {
      type: Date,
      default: null,
    },
    firstError: {
      type: String,
      required: true,
      trim: true,
    },
  },
  {
    timestamps: true,
  },
);

incidentSchema.index(
  { serviceId: 1 },
  {
    unique: true,
    partialFilterExpression: { status: 'open' },
  },
);
incidentSchema.index({ startedAt: -1 });

export const Incident = mongoose.models.Incident || mongoose.model('Incident', incidentSchema);
