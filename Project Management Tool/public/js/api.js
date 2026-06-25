// Synergy API client module

const API_BASE = '/api';

export const auth = {
  setToken(token) {
    localStorage.setItem('synergy_token', token);
  },
  getToken() {
    return localStorage.getItem('synergy_token');
  },
  clearToken() {
    localStorage.removeItem('synergy_token');
  },
  isAuthenticated() {
    return !!this.getToken();
  }
};

// Generic HTTP request wrapper
async function request(endpoint, options = {}) {
  const token = auth.getToken();
  const headers = {
    'Content-Type': 'application/json',
    ...(token && { 'Authorization': `Bearer ${token}` }),
    ...options.headers
  };

  const config = {
    ...options,
    headers
  };

  if (config.body && typeof config.body === 'object') {
    config.body = JSON.stringify(config.body);
  }

  const response = await fetch(`${API_BASE}${endpoint}`, config);
  
  if (response.status === 401) {
    // Session expired
    auth.clearToken();
    window.location.reload();
    throw new Error('Session expired. Please log in again.');
  }

  const data = await response.json();

  if (!response.ok) {
    throw new Error(data.message || 'Something went wrong');
  }

  return data;
}

export const api = {
  // Auth Endpoints
  async register(username, password, name) {
    const data = await request('/auth/register', {
      method: 'POST',
      body: { username, password, name }
    });
    auth.setToken(data.token);
    return data.user;
  },

  async login(username, password) {
    const data = await request('/auth/login', {
      method: 'POST',
      body: { username, password }
    });
    auth.setToken(data.token);
    return data.user;
  },

  async getMe() {
    return request('/auth/me');
  },

  // Users
  async getUsers() {
    return request('/users');
  },

  // Projects
  async getProjects() {
    return request('/projects');
  },

  async createProject(name, description) {
    return request('/projects', {
      method: 'POST',
      body: { name, description }
    });
  },

  async getProjectDetails(id) {
    return request(`/projects/${id}`);
  },

  async inviteMember(projectId, username) {
    return request(`/projects/${projectId}/members`, {
      method: 'POST',
      body: { username }
    });
  },

  // Tasks
  async createTask(projectId, taskData) {
    return request(`/projects/${projectId}/tasks`, {
      method: 'POST',
      body: taskData
    });
  },

  async updateTask(taskId, updates) {
    return request(`/tasks/${taskId}`, {
      method: 'PATCH',
      body: updates
    });
  },

  async deleteTask(taskId) {
    return request(`/tasks/${taskId}`, {
      method: 'DELETE'
    });
  },

  // Comments
  async getComments(taskId) {
    return request(`/tasks/${taskId}/comments`);
  },

  async createComment(taskId, content) {
    return request(`/tasks/${taskId}/comments`, {
      method: 'POST',
      body: { content }
    });
  },

  // Notifications
  async getNotifications() {
    return request('/notifications');
  },

  async markNotificationRead(id) {
    return request(`/notifications/${id}/read`, {
      method: 'PATCH'
    });
  },

  async markAllNotificationsRead() {
    return request('/notifications/read-all', {
      method: 'POST'
    });
  }
};
