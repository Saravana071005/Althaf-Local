import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { cloudinary, ensureCloudinaryConfigured } from '../config/cloudinary.js';
import { env } from '../config/env.js';

const MIME_TO_EXT = {
  'image/jpeg': '.jpg',
  'image/jpg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp',
  'image/gif': '.gif',
};

async function saveImageLocally(buffer, subfolder = 'products', mimetype = 'image/jpeg') {
  const safeFolder = String(subfolder || 'products').replace(/[^a-zA-Z0-9_-]/g, '');
  const ext = MIME_TO_EXT[String(mimetype).toLowerCase()] || '.jpg';
  const filename = `${Date.now()}-${crypto.randomBytes(6).toString('hex')}${ext}`;
  const targetDir = path.join(env.localUploadsDir, safeFolder);
  await fs.mkdir(targetDir, { recursive: true });
  await fs.writeFile(path.join(targetDir, filename), buffer);

  return {
    imageUrl: `/uploads/${safeFolder}/${filename}`,
    cloudinaryPublicId: '',
    storage: 'local',
  };
}

export async function uploadImageBuffer(
  buffer,
  folder = 'altaf-food-court/products',
  mimetype = 'image/jpeg'
) {
  const localSubfolder = folder.includes('upi') ? 'upi' : 'products';

  if (ensureCloudinaryConfigured()) {
    try {
      const uploaded = await new Promise((resolve, reject) => {
        const stream = cloudinary.uploader.upload_stream(
          {
            folder,
            resource_type: 'image',
            transformation: [
              { width: 960, crop: 'limit' },
              { quality: 'auto', fetch_format: 'auto' },
            ],
          },
          (error, result) => {
            if (error) {
              reject(error);
              return;
            }
            resolve({
              imageUrl: result.secure_url,
              cloudinaryPublicId: result.public_id,
              storage: 'cloudinary',
            });
          }
        );
        stream.end(buffer);
      });
      return uploaded;
    } catch (cloudErr) {
      console.warn(
        `[ImageUpload] Cloudinary upload unavailable (${cloudErr.message}); saving locally instead.`
      );
      return saveImageLocally(buffer, localSubfolder, mimetype);
    }
  }

  return saveImageLocally(buffer, localSubfolder, mimetype);
}

export async function deleteCloudinaryAsset(publicId) {
  if (!publicId || !ensureCloudinaryConfigured()) return false;
  try {
    await cloudinary.uploader.destroy(publicId);
    return true;
  } catch (error) {
    console.warn(`[Cloudinary] Failed deleting asset "${publicId}":`, error.message);
    return false;
  }
}
