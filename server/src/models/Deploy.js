import mongoose from 'mongoose';

const deploySchema = new mongoose.Schema(
  {
    serviceId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Service',
      required: true,
    },
    commitSha: {
      type: String,
      required: true,
      trim: true,
      minlength: 4,
      maxlength: 64,
    },
    message: {
      type: String,
      required: true,
      trim: true,
      minlength: 1,
      maxlength: 500,
    },
    author: {
      type: String,
      required: true,
      trim: true,
      minlength: 1,
      maxlength: 120,
    },
    deployedAt: {
      type: Date,
      required: true,
    },
  },
  {
    timestamps: true,
  },
);

deploySchema.index({ serviceId: 1, commitSha: 1, deployedAt: 1 }, { unique: true });

deploySchema.index({ serviceId: 1, deployedAt: -1 });

export const Deploy = mongoose.models.Deploy || mongoose.model('Deploy', deploySchema);
