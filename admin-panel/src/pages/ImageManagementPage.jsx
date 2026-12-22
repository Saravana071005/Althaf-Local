import React, { useState } from 'react';
import { Upload, Cloud } from 'lucide-react';
import { resolveImageUrl } from '../../../../shared/utils/formatters.js';
import { API_BASE_URL } from '../api/client';
import { useAdmin } from '../context/AdminContext';

export default function ImageManagementPage() {
  const { products, updateProduct, health, showToast } = useAdmin();
  const [uploadingId, setUploadingId] = useState(null);

  const handleUploadForProduct = async (product, file) => {
    if (!file) return;
    const formData = new FormData();
    formData.append('image', file);
    setUploadingId(product._id);
    try {
      await updateProduct(product._id, formData);
    } catch (err) {
      showToast(err.message || 'Image upload failed.', 'error');
    } finally {
      setUploadingId(null);
    }
  };

  return (
    <div>
      <div className="card" style={{ padding: '1rem 1.2rem', marginBottom: '1.15rem', display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: '0.75rem' }}>
        <div>
          <strong style={{ color: 'var(--color-burgundy-dark)', display: 'inline-flex', alignItems: 'center', gap: 6 }}>
            <Cloud size={17} /> Single Cloudinary Account Image Manager
          </strong>
          <div style={{ fontSize: '0.84rem', color: 'var(--color-muted)' }}>
            Images uploaded here are processed by the shared backend and stored in Cloudinary; replaced assets automatically replace old Cloudinary objects.
          </div>
        </div>
        <span className={`badge ${health?.cloudinaryConfigured ? 'badge-available' : 'badge-limited'}`}>
          {health?.cloudinaryConfigured ? 'Cloudinary Connected' : 'Cloudinary Env Pending'}
        </span>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(250px, 1fr))', gap: '1rem' }}>
        {products.map((p) => (
          <article key={p._id} className="card" style={{ overflow: 'hidden', display: 'flex', flexDirection: 'column' }}>
            <div style={{ aspectRatio: '4 / 3', background: 'var(--color-cream)', overflow: 'hidden' }}>
              <img
                src={resolveImageUrl(p.imageUrl, API_BASE_URL)}
                alt={p.productName}
                loading="lazy"
                style={{ width: '100%', height: '100%', objectFit: 'cover' }}
              />
            </div>
            <div style={{ padding: '0.9rem 1rem', display: 'flex', flexDirection: 'column', gap: '0.45rem', flex: 1 }}>
              <strong style={{ color: 'var(--color-burgundy-dark)' }}>{p.productName}</strong>
              <div style={{ fontSize: '0.75rem', color: 'var(--color-muted)', wordBreak: 'break-all' }}>
                Public ID: <code>{p.cloudinaryPublicId || 'Seed Placeholder'}</code>
              </div>

              <label className="btn btn-outline btn-sm" style={{ marginTop: 'auto', cursor: 'pointer' }}>
                <Upload size={14} />
                {uploadingId === p._id ? 'Uploading to Cloudinary...' : 'Upload / Replace Photo'}
                <input
                  type="file"
                  accept="image/*"
                  disabled={uploadingId === p._id}
                  onChange={(e) => handleUploadForProduct(p, e.target.files?.[0])}
                  style={{ display: 'none' }}
                />
              </label>
            </div>
          </article>
        ))}
      </div>
    </div>
  );
}
