import React, { useEffect, useState } from 'react';
import { Upload, X, Image as ImageIcon, Trash2 } from 'lucide-react';
import { AVAILABILITY } from '../../../../shared/constants/availability.js';
import { resolveImageUrl } from '../../../../shared/utils/formatters.js';
import { API_BASE_URL } from '../api/client';

export default function ProductFormModal({
  open,
  initialProduct,
  categories,
  onSave,
  onClose,
}) {
  const [productName, setProductName] = useState('');
  const [description, setDescription] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [price, setPrice] = useState('');
  const [displayOrder, setDisplayOrder] = useState('0');
  const [availability, setAvailability] = useState(AVAILABILITY.AVAILABLE);
  const [isVisible, setIsVisible] = useState(true);
  const [isVeg, setIsVeg] = useState(false);
  const [selectedFile, setSelectedFile] = useState(null);
  const [previewUrl, setPreviewUrl] = useState('');
  const [imageUrlInput, setImageUrlInput] = useState('');
  const [removeImage, setRemoveImage] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  useEffect(() => {
    if (!open) return;
    if (initialProduct) {
      setProductName(initialProduct.productName || '');
      setDescription(initialProduct.description || '');
      setCategoryId(initialProduct.categoryId?._id || initialProduct.categoryId || categories[0]?._id || '');
      setPrice(String(initialProduct.price ?? ''));
      setDisplayOrder(String(initialProduct.displayOrder ?? 0));
      setAvailability(initialProduct.availability || AVAILABILITY.AVAILABLE);
      setIsVisible(initialProduct.isVisible !== false);
      setIsVeg(Boolean(initialProduct.isVeg));
      setImageUrlInput(initialProduct.imageUrl || '');
      setPreviewUrl(resolveImageUrl(initialProduct.imageUrl, API_BASE_URL));
      setSelectedFile(null);
      setRemoveImage(false);
    } else {
      setProductName('');
      setDescription('');
      setCategoryId(categories[0]?._id || '');
      setPrice('');
      setDisplayOrder('0');
      setAvailability(AVAILABILITY.AVAILABLE);
      setIsVisible(true);
      setIsVeg(false);
      setImageUrlInput('');
      setPreviewUrl('');
      setSelectedFile(null);
      setRemoveImage(false);
    }
    setErrorMsg('');
    setSubmitting(false);
  }, [open, initialProduct, categories]);

  if (!open) return null;

  const handleFileChange = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setSelectedFile(file);
    setRemoveImage(false);
    setPreviewUrl(URL.createObjectURL(file));
  };

  const handleRemoveImage = () => {
    setSelectedFile(null);
    setPreviewUrl('');
    setImageUrlInput('');
    setRemoveImage(true);
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setErrorMsg('');
    if (!productName.trim()) return setErrorMsg('Product name is required.');
    if (!description.trim()) return setErrorMsg('Description is required.');
    if (!categoryId) return setErrorMsg('Please select a category.');
    const parsedPrice = Number(price);
    if (!Number.isFinite(parsedPrice) || parsedPrice <= 0) {
      return setErrorMsg('Price must be greater than 0.');
    }

    const parsedOrder = Number.isFinite(Number(displayOrder)) ? Math.floor(Number(displayOrder)) : 0;

    const formData = new FormData();
    formData.append('productName', productName.trim());
    formData.append('description', description.trim());
    formData.append('categoryId', categoryId);
    formData.append('price', String(parsedPrice));
    formData.append('displayOrder', String(parsedOrder));
    formData.append('availability', availability);
    formData.append('isVisible', String(isVisible));
    formData.append('isVeg', String(isVeg));
    if (selectedFile) {
      formData.append('image', selectedFile);
    } else if (removeImage) {
      formData.append('removeImage', 'true');
    } else if (imageUrlInput.trim()) {
      formData.append('imageUrl', imageUrlInput.trim());
    }

    setSubmitting(true);
    try {
      await onSave(formData);
    } catch (err) {
      setErrorMsg(err.message || 'Failed to save product.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="product-form-title">
      <form className="modal-card" onSubmit={handleSubmit}>
        <div className="modal-header">
          <h3 id="product-form-title" className="modal-title">
            {initialProduct ? 'Edit Product (Catalog)' : 'Add New Product'}
          </h3>
          <button type="button" className="modal-close-btn" onClick={onClose} aria-label="Close">
            <X size={18} />
          </button>
        </div>

        <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: '0.9rem' }}>
          {errorMsg ? (
            <div style={{ padding: '0.65rem 0.9rem', borderRadius: 8, background: '#fee2e2', color: '#b91c1c', fontSize: '0.86rem', fontWeight: 600 }}>
              {errorMsg}
            </div>
          ) : null}

          <div>
            <label htmlFor="pf-name" className="form-label">Product Name *</label>
            <input
              id="pf-name"
              type="text"
              className="input-field"
              value={productName}
              onChange={(e) => setProductName(e.target.value)}
              placeholder="e.g. Chicken Fried Rice"
            />
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.85rem' }}>
            <div>
              <label htmlFor="pf-cat" className="form-label">Category *</label>
              <select
                id="pf-cat"
                className="select-field"
                value={categoryId}
                onChange={(e) => setCategoryId(e.target.value)}
              >
                {categories.map((cat) => (
                  <option key={cat._id} value={cat._id}>{cat.name}</option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="pf-price" className="form-label">Price (INR ₹) *</label>
              <input
                id="pf-price"
                type="number"
                min="1"
                step="0.5"
                className="input-field"
                value={price}
                onChange={(e) => setPrice(e.target.value)}
                placeholder="190"
              />
            </div>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.85rem' }}>
            <div>
              <label htmlFor="pf-avail" className="form-label">Availability Status</label>
              <select
                id="pf-avail"
                className="select-field"
                value={availability}
                onChange={(e) => setAvailability(e.target.value)}
              >
                <option value={AVAILABILITY.AVAILABLE}>Available</option>
                <option value={AVAILABILITY.UNAVAILABLE}>Unavailable</option>
                <option value={AVAILABILITY.OUT_OF_STOCK}>Out of Stock</option>
                <option value={AVAILABILITY.LIMITED}>Limited Stock</option>
              </select>
            </div>

            <div>
              <label htmlFor="pf-order" className="form-label">Display Order</label>
              <input
                id="pf-order"
                type="number"
                className="input-field"
                value={displayOrder}
                onChange={(e) => setDisplayOrder(e.target.value)}
                placeholder="0"
              />
            </div>
          </div>

          <div>
            <span className="form-label">Visibility &amp; Diet</span>
            <div style={{ display: 'flex', gap: '0.45rem', flexWrap: 'wrap' }}>
              <button
                type="button"
                className={`filter-pill ${isVisible ? 'filter-pill--active' : ''}`}
                onClick={() => setIsVisible((v) => !v)}
              >
                {isVisible ? 'Visible Publicly' : 'Hidden'}
              </button>
              <button
                type="button"
                className={`filter-pill ${isVeg ? 'filter-pill--active' : ''}`}
                onClick={() => setIsVeg((v) => !v)}
              >
                {isVeg ? 'Veg' : 'Non-Veg'}
              </button>
            </div>
          </div>

          <div>
            <label htmlFor="pf-desc" className="form-label">Description *</label>
            <textarea
              id="pf-desc"
              rows={2}
              className="textarea-field"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
            />
          </div>

          <div>
            <span className="form-label">Product Image (Cloudinary / Shared Storage)</span>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.85rem', flexWrap: 'wrap' }}>
              <div
                style={{
                  width: 96,
                  height: 72,
                  borderRadius: 10,
                  overflow: 'hidden',
                  border: '1px solid var(--border-strong)',
                  background: 'var(--bg-primary)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                {previewUrl ? (
                  <img src={previewUrl} alt="Preview" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                ) : (
                  <ImageIcon size={22} color="#64748B" />
                )}
              </div>

              <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap', alignItems: 'center' }}>
                <label className="btn btn-outline btn-sm" style={{ cursor: 'pointer' }}>
                  <Upload size={14} />
                  {selectedFile ? selectedFile.name : previewUrl ? 'Replace Image' : 'Upload Image'}
                  <input
                    type="file"
                    accept="image/*"
                    onChange={handleFileChange}
                    style={{ display: 'none' }}
                  />
                </label>

                {previewUrl || initialProduct?.imageUrl ? (
                  <button
                    type="button"
                    className="btn btn-danger btn-sm"
                    onClick={handleRemoveImage}
                  >
                    <Trash2 size={14} /> Remove Image
                  </button>
                ) : null}
              </div>
            </div>
          </div>
        </div>

        <div className="modal-footer">
          <button type="button" className="btn btn-outline" onClick={onClose}>Cancel</button>
          <button type="submit" className="btn btn-primary" disabled={submitting}>
            {submitting ? 'Saving to MongoDB...' : initialProduct ? 'Save Changes' : 'Create Product'}
          </button>
        </div>
      </form>
    </div>
  );
}
