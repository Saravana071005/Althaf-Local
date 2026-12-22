import { v2 as cloudinary } from 'cloudinary';
import { env, isCloudinaryConfigured } from './env.js';

let configured = false;

export function ensureCloudinaryConfigured() {
  if (!isCloudinaryConfigured()) {
    return false;
  }
  if (!configured) {
    cloudinary.config({
      cloud_name: env.cloudinary.cloudName,
      api_key: env.cloudinary.apiKey,
      api_secret: env.cloudinary.apiSecret,
      secure: true,
    });
    configured = true;
  }
  return true;
}

ensureCloudinaryConfigured();

export { cloudinary };
