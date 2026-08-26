/**
 * Message Templates Gateway
 * Handles all API calls to the backend message templates endpoints
 */

import { getToken } from "shared/auth/gateways/auth-api";

const API_BASE =
  process.env.REACT_APP_API_BASE_URL || "http://localhost:3000/api";

/**
 * Get authorization header
 */
async function getAuthHeader() {
  const token = await getToken();
  return {
    Authorization: `Bearer ${token}`,
    "Content-Type": "application/json",
  };
}

/**
 * Fetch all message templates
 * @param {Object} options - Query options (type, category, limit, skip, etc.)
 * @returns {Promise<Object>} { templates, pagination }
 */
export async function getTemplates(options = {}) {
  try {
    const headers = await getAuthHeader();
    const params = new URLSearchParams(options);
    const response = await fetch(`${API_BASE}/message-templates?${params}`, {
      headers,
    });

    if (!response.ok) {
      throw new Error(`Failed to fetch templates: ${response.status}`);
    }

    const data = await response.json();
    return data.data || { templates: [], pagination: {} };
  } catch (error) {
    console.error("[MessageTemplates Gateway] Get templates error:", error);
    throw error;
  }
}

/**
 * Get templates by type
 * @param {string} type - CONNECTION_REQUEST or DIRECT_MESSAGE
 * @param {Object} options - Query options
 * @returns {Promise<Object>} { templates, pagination }
 */
export async function getTemplatesByType(type, options = {}) {
  try {
    const headers = await getAuthHeader();
    const params = new URLSearchParams(options);
    const response = await fetch(
      `${API_BASE}/message-templates/by-type/${type}?${params}`,
      { headers },
    );

    if (!response.ok) {
      throw new Error(`Failed to fetch templates: ${response.status}`);
    }

    const data = await response.json();
    return data.data || { templates: [], pagination: {} };
  } catch (error) {
    console.error(
      "[MessageTemplates Gateway] Get templates by type error:",
      error,
    );
    throw error;
  }
}

/**
 * Get favorite templates
 * @param {string} type - Optional: CONNECTION_REQUEST or DIRECT_MESSAGE
 * @param {Object} options - Query options
 * @returns {Promise<Object>} { templates, pagination }
 */
export async function getFavoriteTemplates(type = null, options = {}) {
  try {
    const headers = await getAuthHeader();
    const params = new URLSearchParams(type ? { type, ...options } : options);
    const response = await fetch(
      `${API_BASE}/message-templates/favorites?${params}`,
      { headers },
    );

    if (!response.ok) {
      throw new Error(`Failed to fetch favorite templates: ${response.status}`);
    }

    const data = await response.json();
    return data.data || { templates: [], pagination: {} };
  } catch (error) {
    console.error(
      "[MessageTemplates Gateway] Get favorite templates error:",
      error,
    );
    throw error;
  }
}

/**
 * Get single template by ID
 * @param {string} templateId - Template ID
 * @returns {Promise<Object>} Template data
 */
export async function getTemplateById(templateId) {
  try {
    const headers = await getAuthHeader();
    const response = await fetch(
      `${API_BASE}/message-templates/${templateId}`,
      { headers },
    );

    if (!response.ok) {
      throw new Error(`Failed to fetch template: ${response.status}`);
    }

    const data = await response.json();
    return data.data;
  } catch (error) {
    console.error(
      "[MessageTemplates Gateway] Get template by ID error:",
      error,
    );
    throw error;
  }
}

/**
 * Create a new message template
 * @param {Object} templateData - Template data
 * @returns {Promise<Object>} Created template
 */
export async function createTemplate(templateData) {
  try {
    const headers = await getAuthHeader();
    const response = await fetch(`${API_BASE}/message-templates`, {
      method: "POST",
      headers,
      body: JSON.stringify(templateData),
    });

    if (!response.ok) {
      const error = await response.json();
      throw new Error(
        error.message || `Failed to create template: ${response.status}`,
      );
    }

    const data = await response.json();
    return data.data;
  } catch (error) {
    console.error("[MessageTemplates Gateway] Create template error:", error);
    throw error;
  }
}

/**
 * Update an existing template
 * @param {string} templateId - Template ID
 * @param {Object} updates - Data to update
 * @returns {Promise<Object>} Updated template
 */
export async function updateTemplate(templateId, updates) {
  try {
    const headers = await getAuthHeader();
    const response = await fetch(
      `${API_BASE}/message-templates/${templateId}`,
      {
        method: "PUT",
        headers,
        body: JSON.stringify(updates),
      },
    );

    if (!response.ok) {
      const error = await response.json();
      throw new Error(
        error.message || `Failed to update template: ${response.status}`,
      );
    }

    const data = await response.json();
    return data.data;
  } catch (error) {
    console.error("[MessageTemplates Gateway] Update template error:", error);
    throw error;
  }
}

/**
 * Delete a template
 * @param {string} templateId - Template ID
 * @returns {Promise<void>}
 */
export async function deleteTemplate(templateId) {
  try {
    const headers = await getAuthHeader();
    const response = await fetch(
      `${API_BASE}/message-templates/${templateId}`,
      {
        method: "DELETE",
        headers,
      },
    );

    if (!response.ok) {
      throw new Error(`Failed to delete template: ${response.status}`);
    }
  } catch (error) {
    console.error("[MessageTemplates Gateway] Delete template error:", error);
    throw error;
  }
}

/**
 * Use a template (format with variables and track usage)
 * @param {string} templateId - Template ID
 * @param {Object} variables - Variables for template substitution
 * @returns {Promise<Object>} { templateId, type, name, subject, formattedContent, variables }
 */
export async function useTemplate(templateId, variables = {}) {
  try {
    const headers = await getAuthHeader();
    const response = await fetch(
      `${API_BASE}/message-templates/${templateId}/use`,
      {
        method: "POST",
        headers,
        body: JSON.stringify({ variables }),
      },
    );

    if (!response.ok) {
      throw new Error(`Failed to use template: ${response.status}`);
    }

    const data = await response.json();
    return data.data;
  } catch (error) {
    console.error("[MessageTemplates Gateway] Use template error:", error);
    throw error;
  }
}

/**
 * Duplicate a template
 * @param {string} templateId - Template ID to duplicate
 * @param {string} newName - Name for the duplicated template
 * @returns {Promise<Object>} Duplicated template
 */
export async function duplicateTemplate(templateId, newName) {
  try {
    const headers = await getAuthHeader();
    const response = await fetch(
      `${API_BASE}/message-templates/${templateId}/duplicate`,
      {
        method: "POST",
        headers,
        body: JSON.stringify({ newName }),
      },
    );

    if (!response.ok) {
      throw new Error(`Failed to duplicate template: ${response.status}`);
    }

    const data = await response.json();
    return data.data;
  } catch (error) {
    console.error(
      "[MessageTemplates Gateway] Duplicate template error:",
      error,
    );
    throw error;
  }
}

/**
 * Toggle favorite status
 * @param {string} templateId - Template ID
 * @returns {Promise<Object>} Updated template
 */
export async function toggleFavorite(templateId) {
  try {
    const headers = await getAuthHeader();
    const response = await fetch(
      `${API_BASE}/message-templates/${templateId}/favorite`,
      {
        method: "PUT",
        headers,
      },
    );

    if (!response.ok) {
      throw new Error(`Failed to toggle favorite: ${response.status}`);
    }

    const data = await response.json();
    return data.data;
  } catch (error) {
    console.error("[MessageTemplates Gateway] Toggle favorite error:", error);
    throw error;
  }
}

/**
 * Get template statistics
 * @returns {Promise<Object>} Statistics data
 */
export async function getStatistics() {
  try {
    const headers = await getAuthHeader();
    const response = await fetch(`${API_BASE}/message-templates/statistics`, {
      headers,
    });

    if (!response.ok) {
      throw new Error(`Failed to fetch statistics: ${response.status}`);
    }

    const data = await response.json();
    return data.data;
  } catch (error) {
    console.error("[MessageTemplates Gateway] Get statistics error:", error);
    throw error;
  }
}
