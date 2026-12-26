import React, { useEffect, useState } from 'react';
import { Upload, X, Image as ImageIcon, Trash2, Eye, EyeOff, Plus } from 'lucide-react';
import { AVAILABILITY } from '../../../../shared/constants/availability.js';
import { resolveImageUrl } from '../../../../shared/utils/formatters.js';
import { API_BASE_URL } from '../api/client';
import {
  CATEGORY_MAX_LENGTH,
  validateCategoryNameClient,
} from '../utils/categoryValidation';

export default function ProductFormModal({
  open,
  initialProduct,
  categories,
  onCreateCategory,
  onSave,
  onClose,
}) {
  const [productName, setProductName] = useState('');
  const [description, setDescription] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [price, setPrice] = useState('');
  const [displayOrder, setDisplayOrder] = useState('0');
  const [availability, setAvailability] = useState(AVAILABILITY.AVAILABLE);
  const [waiterVisible, setWaiterVisible] = useState(true);
  const [isVisible, setIsVisible] = useState(true);
  const [isVeg, setIsVeg] = useState(false);
  const [selectedFile, setSelectedFile] = useState(null);
  const [previewUrl, setPreviewUrl] = useState('');
  const [imageUrlInput, setImageUrlInput] = useState('');
  const [removeImage, setRemoveImage] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [showInlineCat, setShowInlineCat] = useState(false);
  const [inlineCatName, setInlineCatName] = useState('');
  const [inlineCatBusy, setInlineCatBusy] = useState(false);
  const [inlineCatErr, setInlineCatErr] = useState('');

  useEffect(() => {
    if (!open) return;
    if (initialProduct) {
      setProductName(initialProduct.productName || '');
      setDescription(initialProduct.description || '');
      setCategoryId(initialProduct.categoryId?._id || initialProduct.categoryId || categories[0]?._id || '');
      setPrice(String(initialProduct.price ?? ''));
      setDisplayOrder(String(initialProduct.displayOrder ?? 0));
      setAvailability(initialProduct.availability || AVAILABILITY.AVAILABLE);
      setWaiterVisible(initialProduct.waiterVisible !== false);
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
      setWaiterVisible(true);
      setIsVisible(true);
      setIsVeg(false);
      setImageUrlInput('');
      setPreviewUrl('');
      setSelectedFile(null);
      setRemoveImage(false);
    }
    setErrorMsg('');
    setSubmitting(false);
    setShowInlineCat(false);
    setInlineCatName('');
    setInlineCatBusy(false);
    setInlineCatErr('');
  }, [open, initialProduct]);

  useEffect(() => {
    if (!open) return;
    if (!categoryId && categories.length > 0) {
      setCategoryId(categories[0]._id);
    }
  }, [open, categoryId, categories]);

  useEffect(() => {
    return () => {
      if (previewUrl && previewUrl.startsWith('blob:')) {
        URL.revokeObjectURL(previewUrl);
      }
    };
  }, [previewUrl]);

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
      return setErrorMsg('Price must be a valid number greater than 0.');
    }

    const parsedOrder = Number.isFinite(Number(displayOrder)) ? Math.floor(Number(displayOrder)) : 0;

    let bodyToSend;
    if (selectedFile) {
      const formData = new FormData();
      formData.append('productName', productName.trim());
      formData.append('description', description.trim());
      formData.append('categoryId', categoryId);
      formData.append('price', String(parsedPrice));
      formData.append('displayOrder', String(parsedOrder));
      formData.append('availability', availability);
      formData.append('waiterVisible', String(waiterVisible));
      formData.append('isVisible', String(isVisible));
      formData.append('isVeg', String(isVeg));
      formData.append('image', selectedFile);
      bodyToSend = formData;
    } else {
      bodyToSend = {
        productName: productName.trim(),
        description: description.trim(),
        categoryId,
        price: parsedPrice,
        displayOrder: parsedOrder,
        availability,
        waiterVisible,
        isVisible,
        isVeg,
        ...(removeImage
          ? { removeImage: true }
          : imageUrlInput.trim()
            ? { imageUrl: imageUrlInput.trim() }
            : {}),
      };
    }

    setSubmitting(true);
    try {
      await onSave(bodyToSend);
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
            {initialProduct ? `Edit Product — ${initialProduct.productName}` : 'Add New Product'}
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

          {/* 1. Product Image */}
          <div>
            <span className="form-label">1. Product Image (Upload / Preview / Replace / Remove)</span>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.85rem', flexWrap: 'wrap' }}>
              <div
                style={{
                  width: 104,
                  height: 78,
                  borderRadius: 10,
                  overflow: 'hidden',
                  border: '1px solid var(--border-strong)',
                  background: 'var(--bg-primary)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  flexShrink: 0,
                }}
              >
                {previewUrl ? (
                  <img src={previewUrl} alt="Preview" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                ) : (
                  <ImageIcon size={22} color="#64748B" />
                )}
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.45rem', flex: 1, minWidth: 200 }}>
                <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap', alignItems: 'center' }}>
                  <label className="btn btn-outline btn-sm" style={{ cursor: 'pointer' }}>
                    <Upload size={14} />
                    {selectedFile ? selectedFile.name.slice(0, 22) : previewUrl ? 'Replace Image' : 'Upload Image'}
                    <input
                      type="file"
                      accept="image/*"
                      onChange={handleFileChange}
                      style={{ display: 'none' }}
                    />
                  </label>

                  {previewUrl || (initialProduct?.imageUrl && !removeImage) ? (
                    <button
                      type="button"
                      className="btn btn-danger btn-sm"
                      onClick={handleRemoveImage}
                    >
                      <Trash2 size={14} /> Remove Image
                    </button>
                  ) : null}
                </div>
                <input
                  type="text"
                  className="input-field"
                  style={{ fontSize: '0.78rem', padding: '0.38rem 0.6rem' }}
                  placeholder="Or paste external / asset image URL..."
                  value={removeImage ? '' : imageUrlInput}
                  onChange={(e) => {
                    const nextVal = e.target.value;
                    setImageUrlInput(nextVal);
                    setSelectedFile(null);
                    setRemoveImage(false);
                    setPreviewUrl(nextVal ? resolveImageUrl(nextVal, API_BASE_URL) : '');
                  }}
                />
              </div>
            </div>
          </div>

          {/* 2. Product Name */}
          <div>
            <label htmlFor="pf-name" className="form-label">2. Product Name *</label>
            <input
              id="pf-name"
              type="text"
              className="input-field"
              value={productName}
              onChange={(e) => setProductName(e.target.value)}
              placeholder="e.g. Chicken Fried Rice"
            />
          </div>

          {/* 3. Category & 4. Price */}
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.85rem' }}>
            <div>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6 }}>
                <label htmlFor="pf-cat" className="form-label" style={{ marginBottom: 0 }}>
                  3. Category *
                </label>
                {onCreateCategory ? (
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    style={{ padding: '0.1rem 0.35rem', fontSize: '0.74rem' }}
                    onClick={() => {
                      setShowInlineCat((v) => !v);
                      setInlineCatErr('');
                    }}
                  >
                    <Plus size={12} /> {showInlineCat ? 'Cancel' : 'Add Category'}
                  </button>
                ) : null}
              </div>
              <select
                id="pf-cat"
                className="select-field"
                value={categoryId}
                onChange={(e) => setCategoryId(e.target.value)}
                style={{ marginTop: 6 }}
              >
                {categories.length === 0 ? (
                  <option value="">No categories yet — create one</option>
                ) : null}
                {categories.map((cat) => (
                  <option key={cat._id} value={cat._id}>{cat.name}</option>
                ))}
              </select>

              {showInlineCat && onCreateCategory ? (
                <div style={{ marginTop: 6, display: 'flex', flexDirection: 'column', gap: 4 }}>
                  <div style={{ display: 'flex', gap: 6 }}>
                    <input
                      type="text"
                      className="input-field"
                      style={{ padding: '0.35rem 0.55rem', fontSize: '0.82rem' }}
                      placeholder="New category name"
                      maxLength={CATEGORY_MAX_LENGTH}
                      disabled={inlineCatBusy}
                      value={inlineCatName}
                      onChange={(e) => {
                        setInlineCatName(e.target.value);
                        if (inlineCatErr) setInlineCatErr('');
                      }}
                    />
                    <button
                      type="button"
                      className="btn btn-primary btn-sm"
                      disabled={inlineCatBusy}
                      onClick={async () => {
                        if (inlineCatBusy) return;
                        const check = validateCategoryNameClient(inlineCatName, categories);
                        if (!check.valid) {
                          setInlineCatErr(check.error);
                          return;
                        }
                        setInlineCatErr('');
                        setInlineCatBusy(true);
                        try {
                          const created = await onCreateCategory(check.cleaned);
                          if (created?._id) setCategoryId(created._id);
                          setInlineCatName('');
                          setShowInlineCat(false);
                        } catch (err) {
                          setInlineCatErr(err?.message || 'Unable to add category.');
                        } finally {
                          setInlineCatBusy(false);
                        }
                      }}
                    >
                      {inlineCatBusy ? 'Saving...' : 'Save'}
                    </button>
                  </div>
                  {inlineCatErr ? (
                    <span style={{ fontSize: '0.75rem', color: '#b91c1c', fontWeight: 600 }}>
                      {inlineCatErr}
                    </span>
                  ) : null}
                </div>
              ) : null}
            </div>

            <div>
              <label htmlFor="pf-price" className="form-label">4. Selling Price (INR ₹) *</label>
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

          {/* 5. Food Availability & 6. Waiter Menu Visibility */}
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.85rem' }}>
            <div>
              <label htmlFor="pf-avail" className="form-label">5. Food Availability (Ordering Allowed)</label>
              <select
                id="pf-avail"
                className="select-field"
                value={availability}
                onChange={(e) => setAvailability(e.target.value)}
              >
                <option value={AVAILABILITY.AVAILABLE}>Available (Can Order)</option>
                <option value={AVAILABILITY.UNAVAILABLE}>Unavailable (Cannot Order)</option>
                <option value={AVAILABILITY.OUT_OF_STOCK}>Out of Stock (Cannot Order)</option>
                <option value={AVAILABILITY.LIMITED}>Limited Stock</option>
              </select>
            </div>

            <div>
              <label htmlFor="pf-waiter-vis" className="form-label">6. Waiter Menu Visibility</label>
              <select
                id="pf-waiter-vis"
                className="select-field"
                value={waiterVisible ? 'true' : 'false'}
                onChange={(e) => setWaiterVisible(e.target.value === 'true')}
              >
                <option value="true">Show in Waiter Menu</option>
                <option value="false">Hide from Waiter Menu</option>
              </select>
            </div>
          </div>

          {/* Public Visibility, Display Order & Diet */}
          <div style={{ display: 'grid', gridTemplateColumns: '1fr auto', gap: '0.85rem', alignItems: 'end' }}>
            <div>
              <span className="form-label">Public Menu &amp; Diet Preferences</span>
              <div style={{ display: 'flex', gap: '0.45rem', flexWrap: 'wrap' }}>
                <button
                  type="button"
                  className={`filter-pill ${isVisible ? 'filter-pill--active' : ''}`}
                  onClick={() => setIsVisible((v) => !v)}
                >
                  {isVisible ? <Eye size={13} /> : <EyeOff size={13} />}
                  <span style={{ marginLeft: 4 }}>
                    {isVisible ? 'Visible on Websites' : 'Hidden on Websites'}
                  </span>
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

            <div style={{ minWidth: 110 }}>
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

          {/* 7. Description */}
          <div>
            <label htmlFor="pf-desc" className="form-label">7. Product Description *</label>
            <textarea
              id="pf-desc"
              rows={2}
              className="textarea-field"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Describe ingredients, portion size, spice profile..."
            />
          </div>
        </div>

        <div className="modal-footer">
          <button type="button" className="btn btn-outline" onClick={onClose} disabled={submitting}>
            Cancel
          </button>
          <button type="submit" className="btn btn-primary" disabled={submitting}>
            {submitting ? 'Saving Changes...' : initialProduct ? 'Save Changes' : 'Create Product'}
          </button>
        </div>
      </form>
    </div>
  );
}
