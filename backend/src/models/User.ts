import mongoose from 'mongoose';
import bcrypt from 'bcryptjs';
import { ROLES } from '../config/roles';
import { SECTIONS } from '../config/sections';

const SALT_ROUNDS = 12;

// Giveaways has its own accounts, separate from the inventory system's.
const userSchema = new mongoose.Schema(
  {
    // The "ID" typed on the login screen. Stored lowercase so login is case-insensitive.
    userId: { type: String, required: true, unique: true, trim: true, lowercase: true, minlength: 3, maxlength: 16 },
    name: { type: String, required: true, trim: true, maxlength: 80 },
    passwordHash: { type: String, required: true, select: false },
    role: { type: String, enum: ROLES, default: 'encoder' },
    // The section an encoder works in (config/sections.ts). The manager sees every section, so it
    // doesn't apply to them.
    section: { type: String, enum: SECTIONS, default: 'giveaways' },
    isActive: { type: Boolean, default: true },
    lastLoginAt: Date,
  },
  {
    timestamps: true,
    toJSON: {
      transform: (doc, ret: { passwordHash?: string; __v?: number }) => {
        delete ret.passwordHash;
        delete ret.__v;
        return ret;
      },
    },
  },
);

userSchema.methods.setPassword = async function setPassword(password: string) {
  this.passwordHash = await bcrypt.hash(password, SALT_ROUNDS);
};

export = Object.assign(mongoose.model('User', userSchema), { ROLES });
