require('dotenv').config();
const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const jwt = require('jsonwebtoken');
const bcrypt = require('bcryptjs');
const cors = require('cors');
const path = require('path');
const db = require('./database');

const app = express();
const server = http.createServer(app);
const io = new Server(server, {
  cors: {
    origin: '*',
    methods: ['GET', 'POST', 'PATCH', 'DELETE']
  }
});

const PORT = process.env.PORT || 3000;
const JWT_SECRET = process.env.JWT_SECRET || 'fallback_secret_key';

// Middleware
app.use(cors());
app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

// Authentication Middleware
function authenticateToken(req, res, next) {
  const authHeader = req.headers['authorization'];
  const token = authHeader && authHeader.split(' ')[1];

  if (!token) {
    return res.status(401).json({ message: 'Access token missing' });
  }

  jwt.verify(token, JWT_SECRET, (err, decoded) => {
    if (err) {
      return res.status(403).json({ message: 'Invalid or expired token' });
    }
    req.user = decoded;
    next();
  });
}

// Socket Connection Map (userId -> socketId)
const onlineUsers = new Map();
// Active rooms track (projectId -> Set of userIds)
const projectActiveUsers = new Map();

// Generate a random bright color for user avatars
function getRandomColor() {
  const colors = [
    '#f43f5e', '#ec4899', '#d946ef', '#a855f7', '#8b5cf6', 
    '#6366f1', '#3b82f6', '#0ea5e9', '#06b6d4', '#14b8a6', 
    '#10b981', '#22c55e', '#84cc16', '#eab308', '#f97316'
  ];
  return colors[Math.floor(Math.random() * colors.length)];
}

// Helper to push a notification and send via socket if user is online
function createAndSendNotification(userId, content, details = {}) {
  const notification = db.insert('notifications', {
    userId,
    content,
    taskId: details.taskId || null,
    projectId: details.projectId || null,
    read: false
  });

  const userSocketId = onlineUsers.get(userId);
  if (userSocketId) {
    io.to(userSocketId).emit('notification', notification);
  }
  return notification;
}

// ---------------- API ENDPOINTS ----------------

// 1. AUTHENTICATION
app.post('/api/auth/register', (req, res) => {
  const { username, password, name } = req.body;
  if (!username || !password || !name) {
    return res.status(400).json({ message: 'Missing fields' });
  }

  const existing = db.findOne('users', u => u.username.toLowerCase() === username.toLowerCase());
  if (existing) {
    return res.status(400).json({ message: 'Username already taken' });
  }

  const hashedPassword = bcrypt.hashSync(password, 10);
  const color = getRandomColor();

  const user = db.insert('users', {
    username: username.trim(),
    password: hashedPassword,
    name: name.trim(),
    color
  });

  // Remove password from response
  const { password: _, ...userWithoutPassword } = user;
  const token = jwt.sign({ id: user.id, username: user.username }, JWT_SECRET, { expiresIn: '7d' });

  res.status(201).json({ user: userWithoutPassword, token });
});

app.post('/api/auth/login', (req, res) => {
  const { username, password } = req.body;
  if (!username || !password) {
    return res.status(400).json({ message: 'Missing fields' });
  }

  const user = db.findOne('users', u => u.username.toLowerCase() === username.toLowerCase());
  if (!user || !bcrypt.compareSync(password, user.password)) {
    return res.status(400).json({ message: 'Invalid username or password' });
  }

  const { password: _, ...userWithoutPassword } = user;
  const token = jwt.sign({ id: user.id, username: user.username }, JWT_SECRET, { expiresIn: '7d' });

  res.json({ user: userWithoutPassword, token });
});

app.get('/api/auth/me', authenticateToken, (req, res) => {
  const user = db.getById('users', req.user.id);
  if (!user) {
    return res.status(404).json({ message: 'User not found' });
  }
  const { password: _, ...userWithoutPassword } = user;
  res.json(userWithoutPassword);
});

// 2. USERS
app.get('/api/users', authenticateToken, (req, res) => {
  const users = db.get('users').map(({ password, ...u }) => u);
  res.json(users);
});

// 3. PROJECTS
app.get('/api/projects', authenticateToken, (req, res) => {
  const userId = req.user.id;
  const projects = db.find('projects', p => p.ownerId === userId || p.members.includes(userId));
  res.json(projects);
});

app.post('/api/projects', authenticateToken, (req, res) => {
  const { name, description } = req.body;
  if (!name) {
    return res.status(400).json({ message: 'Project name is required' });
  }

  const project = db.insert('projects', {
    name: name.trim(),
    description: (description || '').trim(),
    ownerId: req.user.id,
    members: [req.user.id]
  });

  res.status(201).json(project);
});

app.get('/api/projects/:id', authenticateToken, (req, res) => {
  const { id } = req.params;
  const userId = req.user.id;

  const project = db.getById('projects', id);
  if (!project) {
    return res.status(404).json({ message: 'Project not found' });
  }

  if (project.ownerId !== userId && !project.members.includes(userId)) {
    return res.status(403).json({ message: 'Access denied' });
  }

  // Get project members detail
  const memberDetails = db.find('users', u => project.members.includes(u.id))
                          .map(({ password, ...u }) => u);

  // Get tasks for project
  const tasks = db.find('tasks', t => t.projectId === id);

  res.json({
    ...project,
    memberDetails,
    tasks
  });
});

app.post('/api/projects/:id/members', authenticateToken, (req, res) => {
  const { id } = req.params;
  const { username } = req.body;
  const currentUserId = req.user.id;

  const project = db.getById('projects', id);
  if (!project) {
    return res.status(404).json({ message: 'Project not found' });
  }

  if (project.ownerId !== currentUserId && !project.members.includes(currentUserId)) {
    return res.status(403).json({ message: 'Access denied' });
  }

  const userToInvite = db.findOne('users', u => u.username.toLowerCase() === username.toLowerCase());
  if (!userToInvite) {
    return res.status(404).json({ message: 'User not found' });
  }

  if (project.members.includes(userToInvite.id)) {
    return res.status(400).json({ message: 'User is already a member of this project' });
  }

  // Update project members
  const updatedMembers = [...project.members, userToInvite.id];
  db.update('projects', id, { members: updatedMembers });

  // Notify the user
  const currentUser = db.getById('users', currentUserId);
  createAndSendNotification(
    userToInvite.id,
    `${currentUser.name} invited you to join the project "${project.name}"`,
    { projectId: id }
  );

  // Notify everyone in the project that members list updated
  io.to(`project:${id}`).emit('members-updated', {
    projectId: id,
    members: updatedMembers
  });

  res.json({ message: 'Member added successfully', userId: userToInvite.id });
});

// 4. TASKS
app.post('/api/projects/:id/tasks', authenticateToken, (req, res) => {
  const { id: projectId } = req.params;
  const { title, description, priority, assigneeId, dueDate } = req.body;
  const currentUserId = req.user.id;

  const project = db.getById('projects', projectId);
  if (!project) {
    return res.status(404).json({ message: 'Project not found' });
  }

  if (!title) {
    return res.status(400).json({ message: 'Task title is required' });
  }

  const task = db.insert('tasks', {
    projectId,
    title: title.trim(),
    description: (description || '').trim(),
    status: 'todo',
    priority: priority || 'medium',
    dueDate: dueDate || null,
    assigneeId: assigneeId || null,
    creatorId: currentUserId
  });

  // Notify assignee if assigned
  if (assigneeId && assigneeId !== currentUserId) {
    const creatorUser = db.getById('users', currentUserId);
    createAndSendNotification(
      assigneeId,
      `${creatorUser.name} assigned the task "${task.title}" to you in "${project.name}"`,
      { taskId: task.id, projectId }
    );
  }

  // Broadcast to project room
  io.to(`project:${projectId}`).emit('board-update', { projectId });

  res.status(201).json(task);
});

app.patch('/api/tasks/:id', authenticateToken, (req, res) => {
  const { id } = req.params;
  const updates = req.body;
  const currentUserId = req.user.id;

  const task = db.getById('tasks', id);
  if (!task) {
    return res.status(404).json({ message: 'Task not found' });
  }

  const project = db.getById('projects', task.projectId);
  if (!project.members.includes(currentUserId) && project.ownerId !== currentUserId) {
    return res.status(403).json({ message: 'Access denied' });
  }

  const oldAssigneeId = task.assigneeId;
  const updatedTask = db.update('tasks', id, updates);

  // Check if assignee has changed and notify new assignee
  if (updates.assigneeId && updates.assigneeId !== oldAssigneeId && updates.assigneeId !== currentUserId) {
    const updater = db.getById('users', currentUserId);
    createAndSendNotification(
      updates.assigneeId,
      `${updater.name} assigned the task "${updatedTask.title}" to you in "${project.name}"`,
      { taskId: id, projectId: project.id }
    );
  }

  // Notify if status changed (completed/review etc)
  if (updates.status && updates.status !== task.status) {
    const updater = db.getById('users', currentUserId);
    // Notify assignee if someone else moved the task
    if (task.assigneeId && task.assigneeId !== currentUserId) {
      createAndSendNotification(
        task.assigneeId,
        `${updater.name} moved your task "${updatedTask.title}" to "${updates.status.replace('_', ' ').toUpperCase()}"`,
        { taskId: id, projectId: project.id }
      );
    }
  }

  // Broadcast to project room
  io.to(`project:${task.projectId}`).emit('board-update', { projectId: task.projectId });

  res.json(updatedTask);
});

app.delete('/api/tasks/:id', authenticateToken, (req, res) => {
  const { id } = req.params;
  const currentUserId = req.user.id;

  const task = db.getById('tasks', id);
  if (!task) {
    return res.status(404).json({ message: 'Task not found' });
  }

  const project = db.getById('projects', task.projectId);
  if (project.ownerId !== currentUserId && !project.members.includes(currentUserId)) {
    return res.status(403).json({ message: 'Access denied' });
  }

  db.delete('tasks', id);
  // Delete cascade comments
  db.deleteMany('comments', c => c.taskId === id);

  // Broadcast to project room
  io.to(`project:${task.projectId}`).emit('board-update', { projectId: task.projectId });

  res.json({ message: 'Task deleted successfully' });
});

// 5. COMMENTS
app.get('/api/tasks/:id/comments', authenticateToken, (req, res) => {
  const { id: taskId } = req.params;
  const task = db.getById('tasks', taskId);
  if (!task) {
    return res.status(404).json({ message: 'Task not found' });
  }

  const comments = db.find('comments', c => c.taskId === taskId);
  const commentsWithUsers = comments.map(comment => {
    const user = db.getById('users', comment.userId);
    return {
      ...comment,
      user: user ? { id: user.id, name: user.name, username: user.username, color: user.color } : null
    };
  });

  res.json(commentsWithUsers);
});

app.post('/api/tasks/:id/comments', authenticateToken, (req, res) => {
  const { id: taskId } = req.params;
  const { content } = req.body;
  const currentUserId = req.user.id;

  if (!content) {
    return res.status(400).json({ message: 'Comment content cannot be empty' });
  }

  const task = db.getById('tasks', taskId);
  if (!task) {
    return res.status(404).json({ message: 'Task not found' });
  }

  const comment = db.insert('comments', {
    taskId,
    userId: currentUserId,
    content: content.trim()
  });

  const currentUser = db.getById('users', currentUserId);
  const commentWithUser = {
    ...comment,
    user: { id: currentUser.id, name: currentUser.name, username: currentUser.username, color: currentUser.color }
  };

  // Broadcast to project room so open modals can update comments
  io.to(`project:${task.projectId}`).emit('new-comment', { taskId, comment: commentWithUser });

  // Notify the assignee if comment by someone else
  if (task.assigneeId && task.assigneeId !== currentUserId) {
    createAndSendNotification(
      task.assigneeId,
      `${currentUser.name} commented on your task "${task.title}": "${content.substring(0, 30)}${content.length > 30 ? '...' : ''}"`,
      { taskId, projectId: task.projectId }
    );
  }

  res.status(201).json(commentWithUser);
});

// 6. NOTIFICATIONS
app.get('/api/notifications', authenticateToken, (req, res) => {
  const notifications = db.find('notifications', n => n.userId === req.user.id);
  res.json(notifications);
});

app.patch('/api/notifications/:id/read', authenticateToken, (req, res) => {
  const { id } = req.params;
  const notification = db.getById('notifications', id);

  if (!notification || notification.userId !== req.user.id) {
    return res.status(404).json({ message: 'Notification not found' });
  }

  const updated = db.update('notifications', id, { read: true });
  res.json(updated);
});

app.post('/api/notifications/read-all', authenticateToken, (req, res) => {
  const notifications = db.find('notifications', n => n.userId === req.user.id && !n.read);
  notifications.forEach(n => {
    db.update('notifications', n.id, { read: true });
  });
  res.json({ message: 'All notifications marked as read' });
});

// ---------------- SOCKET EVENTS ----------------
io.on('connection', (socket) => {
  let authenticatedUserId = null;

  // Client identifies itself
  socket.on('authenticate', (token) => {
    try {
      const decoded = jwt.verify(token, JWT_SECRET);
      authenticatedUserId = decoded.id;
      onlineUsers.set(authenticatedUserId, socket.id);
      
      // Update online status in all projects
      console.log(`User ${decoded.username} connected`);
    } catch (e) {
      socket.disconnect();
    }
  });

  // User joins a project room
  socket.on('join-project', ({ projectId }) => {
    if (!authenticatedUserId) return;
    
    socket.join(`project:${projectId}`);

    // Add user to active view list for this project
    if (!projectActiveUsers.has(projectId)) {
      projectActiveUsers.set(projectId, new Set());
    }
    projectActiveUsers.get(projectId).add(authenticatedUserId);

    // Broadcast updated active user list
    broadcastActiveUsers(projectId);
  });

  // User leaves project room
  socket.on('leave-project', ({ projectId }) => {
    if (!authenticatedUserId) return;
    
    socket.leave(`project:${projectId}`);

    if (projectActiveUsers.has(projectId)) {
      projectActiveUsers.get(projectId).delete(authenticatedUserId);
      broadcastActiveUsers(projectId);
    }
  });

  socket.on('disconnect', () => {
    if (authenticatedUserId) {
      onlineUsers.delete(authenticatedUserId);
      console.log(`User ID ${authenticatedUserId} disconnected`);

      // Remove from all project active view sets
      projectActiveUsers.forEach((userSet, projectId) => {
        if (userSet.has(authenticatedUserId)) {
          userSet.delete(authenticatedUserId);
          broadcastActiveUsers(projectId);
        }
      });
    }
  });
});

function broadcastActiveUsers(projectId) {
  const activeIds = Array.from(projectActiveUsers.get(projectId) || []);
  const users = db.find('users', u => activeIds.includes(u.id))
                  .map(({ id, name, color, username }) => ({ id, name, color, username }));
  
  io.to(`project:${projectId}`).emit('active-users', { projectId, users });
}

// HTML SPA route fallback
app.get('*', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

// Start Server
server.listen(PORT, () => {
  console.log(`Collaborative Board Server running on http://localhost:${PORT}`);
});
