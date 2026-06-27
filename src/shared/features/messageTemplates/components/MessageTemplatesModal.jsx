import React, { useState, useEffect } from 'react';
import * as I from 'core/components/Icon/Icon.jsx';
import {
  getTemplatesByType,
  createTemplate,
  useTemplate,
  toggleFavorite,
  deleteTemplate,
} from '../gateways/messageTemplates.gateway';
import './MessageTemplatesModal.css';

const TEMPLATE_TYPES = {
  CONNECTION_REQUEST: 'CONNECTION_REQUEST',
  DIRECT_MESSAGE: 'DIRECT_MESSAGE',
};

export default function MessageTemplatesModal({ type = 'CONNECTION_REQUEST', onSelect, onClose }) {
  const [activeTab, setActiveTab] = useState(type);
  const [templates, setTemplates] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [showCreateForm, setShowCreateForm] = useState(false);
  const [formData, setFormData] = useState({
    name: '',
    content: '',
    subject: '',
    description: '',
  });
  const [creating, setCreating] = useState(false);

  // Load templates
  useEffect(() => {
    loadTemplates(activeTab);
  }, [activeTab]);

  const loadTemplates = async (tabType) => {
    try {
      setLoading(true);
      setError(null);
      const result = await getTemplatesByType(tabType, { limit: 50 });
      setTemplates(result.templates || []);
    } catch (err) {
      setError(err.message);
      console.error('Failed to load templates:', err);
    } finally {
      setLoading(false);
    }
  };

  const handleCreateTemplate = async (e) => {
    e.preventDefault();
    if (!formData.name.trim() || !formData.content.trim()) {
      setError('Name and content are required');
      return;
    }

    try {
      setCreating(true);
      const newTemplate = await createTemplate({
        name: formData.name,
        content: formData.content,
        subject: formData.subject,
        description: formData.description,
        type: activeTab,
        category: 'other',
      });

      setTemplates([newTemplate, ...templates]);
      setFormData({ name: '', content: '', subject: '', description: '' });
      setShowCreateForm(false);
      setError(null);
    } catch (err) {
      setError(err.message);
    } finally {
      setCreating(false);
    }
  };

  const handleSelectTemplate = async (template) => {
    try {
      const result = await useTemplate(template._id, {});
      if (onSelect) {
        onSelect({
          id: template._id,
          name: template.name,
          content: result.formattedContent,
          subject: template.subject,
          type: template.type,
        });
      }
      onClose();
    } catch (err) {
      setError(err.message);
    }
  };

  const handleToggleFavorite = async (e, templateId) => {
    e.stopPropagation();
    try {
      await toggleFavorite(templateId);
      setTemplates(
        templates.map((t) =>
          t._id === templateId ? { ...t, isFavorite: !t.isFavorite } : t
        )
      );
    } catch (err) {
      setError(err.message);
    }
  };

  const handleDeleteTemplate = async (e, templateId) => {
    e.stopPropagation();
    if (window.confirm('Are you sure you want to delete this template?')) {
      try {
        await deleteTemplate(templateId);
        setTemplates(templates.filter((t) => t._id !== templateId));
      } catch (err) {
        setError(err.message);
      }
    }
  };

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal-content msg-templates-modal" onClick={(e) => e.stopPropagation()}>
        {/* Header */}
        <div className="modal-header">
          <h3>Message Templates</h3>
          <button className="btn-icon btn-ghost" onClick={onClose}>
            <I.X />
          </button>
        </div>

        {/* Tabs */}
        <div className="template-tabs-container">
          {Object.entries(TEMPLATE_TYPES).map(([key, value]) => (
            <button
              key={value}
              className="template-tab"
              data-active={activeTab === value}
              onClick={() => setActiveTab(value)}
            >
              {key.replace('_', ' ')}
            </button>
          ))}
        </div>

        {/* Error message */}
        {error && (
          <div className="error-message">
            <I.AlertCircle /> {error}
          </div>
        )}

        {/* Create form */}
        {showCreateForm && (
          <div className="create-template-form">
            <h4>Create New Template</h4>
            <form onSubmit={handleCreateTemplate}>
              <input
                type="text"
                placeholder="Template name"
                value={formData.name}
                onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                maxLength={100}
                disabled={creating}
              />
              {activeTab === TEMPLATE_TYPES.DIRECT_MESSAGE && (
                <input
                  type="text"
                  placeholder="Subject (optional)"
                  value={formData.subject}
                  onChange={(e) => setFormData({ ...formData, subject: e.target.value })}
                  maxLength={200}
                  disabled={creating}
                />
              )}
              <textarea
                placeholder="Template content (use {{name}}, {{company}}, {{title}})"
                value={formData.content}
                onChange={(e) => setFormData({ ...formData, content: e.target.value })}
                maxLength={5000}
                disabled={creating}
                rows={4}
              />
              <input
                type="text"
                placeholder="Description (optional)"
                value={formData.description}
                onChange={(e) => setFormData({ ...formData, description: e.target.value })}
                maxLength={500}
                disabled={creating}
              />
              <div className="form-actions">
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  onClick={() => setShowCreateForm(false)}
                  disabled={creating}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="btn btn-primary btn-sm"
                  disabled={creating || !formData.name.trim() || !formData.content.trim()}
                >
                  {creating ? 'Creating...' : 'Create Template'}
                </button>
              </div>
            </form>
          </div>
        )}

        {/* Templates list */}
        <div className="templates-list">
          {loading ? (
            <div className="loading-state">
              <div className="spinner"></div>
              <p>Loading templates...</p>
            </div>
          ) : templates.length === 0 ? (
            <div className="empty-state">
              <I.FileText />
              <h4>No templates yet</h4>
              <p>Create your first {activeTab.toLowerCase().replace('_', ' ')} template to get started.</p>
            </div>
          ) : (
            templates.map((template) => (
              <div
                key={template._id}
                className="template-item"
                onClick={() => handleSelectTemplate(template)}
              >
                <div className="template-info">
                  <h4>{template.name}</h4>
                  {template.description && <p className="desc">{template.description}</p>}
                  <p className="preview">{template.content.substring(0, 80)}...</p>
                </div>
                <div className="template-actions">
                  <button
                    className="btn-icon btn-ghost"
                    onClick={(e) => handleToggleFavorite(e, template._id)}
                    title="Toggle favorite"
                  >
                    {template.isFavorite ? <I.Heart /> : <I.HeartOutline />}
                  </button>
                  <button
                    className="btn-icon btn-ghost"
                    onClick={(e) => handleDeleteTemplate(e, template._id)}
                    title="Delete template"
                  >
                    <I.Trash2 />
                  </button>
                </div>
              </div>
            ))
          )}
        </div>

        {/* Footer */}
        <div className="modal-footer">
          {!showCreateForm && (
            <button
              className="btn btn-primary btn-sm"
              onClick={() => setShowCreateForm(true)}
            >
              <I.Plus /> Create Template
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
