// Synergy real-time WebSockets module
import { auth } from './api.js';

let socket = null;
const eventListeners = new Map();

export const socketService = {
  connect(token) {
    if (socket) return;

    //io is defined globally from socket.io script in index.html
    socket = io();

    socket.on('connect', () => {
      console.log('Connected to WebSocket server');
      socket.emit('authenticate', token);
    });

    // Handle generic incoming events and route them to registered listeners
    const events = ['notification', 'board-update', 'new-comment', 'members-updated', 'active-users'];
    events.forEach(eventName => {
      socket.on(eventName, (data) => {
        const listeners = eventListeners.get(eventName) || [];
        listeners.forEach(callback => callback(data));
      });
    });

    socket.on('disconnect', () => {
      console.log('Disconnected from WebSocket server');
    });
  },

  disconnect() {
    if (socket) {
      socket.disconnect();
      socket = null;
    }
  },

  joinProject(projectId) {
    if (socket) {
      socket.emit('join-project', { projectId });
    }
  },

  leaveProject(projectId) {
    if (socket) {
      socket.emit('leave-project', { projectId });
    }
  },

  // Register listener callback for custom events
  on(event, callback) {
    if (!eventListeners.has(event)) {
      eventListeners.set(event, []);
    }
    eventListeners.get(event).push(callback);
  },

  // Remove listener
  off(event, callback) {
    if (!eventListeners.has(event)) return;
    const listeners = eventListeners.get(event);
    eventListeners.set(event, listeners.filter(cb => cb !== callback));
  }
};
