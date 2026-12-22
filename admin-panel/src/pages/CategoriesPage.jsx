import React, { useState } from 'react';
import { Plus, Pencil, Trash2, Check, X, Tags } from 'lucide-react';
import ConfirmDialog from '../components/ConfirmDialog';
import { useAdmin } from '../context/AdminContext';

export default function CategoriesPage() {
  const { categories, createCategory, renameCategory, deleteCategory, showToast } = useAdmin();
  const [newName, setNewName] = useState('');
  const [editingId, setEditingId] = useState(null);
  const [editVal, setEditVal] = useState('');
  const [deletingCat, setDeletingCat] = useState(null);

  const handleAdd = async (e) => {
    e.preventDefault();
    if (!newName.trim()) return;
    try {
      await createCategory(newName.trim());
      setNewName('');
    } catch (err) {
      showToast(err.message, 'error');
    }
  };

  const handleSaveRename = async (id) => {
    try {
      await renameCategory(id, editVal.trim());
      setEditingId(null);
    } catch (err) {
      showToast(err.message, 'error');
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1.15rem' }}>
      <form
        onSubmit={handleAdd}
        className="card"
        style={{ padding: '1.1rem 1.2rem', display: 'flex', flexWrap: 'wrap', alignItems: 'flex-end', gap: '0.8rem' }}
      >
        <div style={{ flex: 1, minWidth: 240 }}>
          <label htmlFor="cat-create" className="form-label">New Category Name</label>
          <input
            id="cat-create"
            type="text"
            className="input-field"
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            placeholder="e.g. Desserts, Tandoor Breads"
          />
        </div>
        <button type="submit" className="btn btn-primary">
          <Plus size={16} /> Add Category
        </button>
      </form>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(260px, 1fr))', gap: '1rem' }}>
        {categories.map((cat) => (
          <div key={cat._id} className="card" style={{ padding: '1.1rem' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.6rem' }}>
              {editingId === cat._id ? (
                <div style={{ display: 'flex', gap: '0.35rem', flex: 1 }}>
                  <input
                    type="text"
                    className="input-field"
                    style={{ padding: '0.35rem 0.6rem' }}
                    value={editVal}
                    onChange={(e) => setEditVal(e.target.value)}
                  />
                  <button type="button" className="btn btn-success btn-sm" onClick={() => handleSaveRename(cat._id)}>
                    <Check size={14} />
                  </button>
                  <button type="button" className="btn btn-ghost btn-sm" onClick={() => setEditingId(null)}>
                    <X size={14} />
                  </button>
                </div>
              ) : (
                <>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                    <Tags size={16} color="#172947" />
                    <strong style={{ fontFamily: 'var(--font-display)', fontSize: '1.15rem', color: 'var(--color-burgundy-dark)' }}>
                      {cat.name}
                    </strong>
                  </div>
                  <div style={{ display: 'flex', gap: '0.3rem' }}>
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      onClick={() => {
                        setEditingId(cat._id);
                        setEditVal(cat.name);
                      }}
                    >
                      <Pencil size={14} />
                    </button>
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      style={{ color: 'var(--status-unavailable-text)' }}
                      onClick={() => setDeletingCat(cat)}
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                </>
              )}
            </div>
            <div style={{ fontSize: '0.84rem', color: 'var(--color-muted)' }}>
              <strong>{cat.productCount || 0}</strong> products •{' '}
              <span style={{ color: '#15803d', fontWeight: 600 }}>{cat.availableCount || 0} available</span>
            </div>
          </div>
        ))}
      </div>

      <ConfirmDialog
        open={Boolean(deletingCat)}
        title="Delete Category?"
        message={deletingCat ? `Delete "${deletingCat.name}"? Categories with existing products cannot be deleted.` : ''}
        confirmLabel="Delete"
        variant="danger"
        onConfirm={async () => {
          try {
            if (deletingCat) await deleteCategory(deletingCat._id);
          } catch (err) {
            showToast(err.message, 'error');
          } finally {
            setDeletingCat(null);
          }
        }}
        onCancel={() => setDeletingCat(null)}
      />
    </div>
  );
}
