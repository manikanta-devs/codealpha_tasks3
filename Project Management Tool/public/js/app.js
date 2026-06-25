// Synergy main application orchestrator
import { api, auth } from './api.js';
import { socketService } from './socket.js';
import { ui, modal, showToast } from './ui.js';

// Application state
let currentUser = null;
let projects = [];
let activeProject = null;
let activeProjectDetails = null;
let activeTask = null;
let activeTaskComments = [];
let notifications = [];

// Track views
let currentView = 'dashboard'; // 'dashboard' | 'project'

// ---------------- APP NAVIGATION ----------------
async function navigateTo(view, params = {}) {
  currentView = view;
  modal.closeAll();

  // Highlight sidebar navigation
  document.getElementById('nav-dashboard-btn').classList.toggle('active', view === 'dashboard');

  if (view === 'dashboard') {
    // Leave previous socket room if any
    if (activeProject) {
      socketService.leaveProject(activeProject.id);
      activeProject = null;
      activeProjectDetails = null;
    }

    document.getElementById('header-project-name').textContent = 'Dashboard';
    document.getElementById('dashboard-view').classList.remove('hidden');
    document.getElementById('project-view').classList.add('hidden');
    document.getElementById('active-users-bar').classList.add('hidden');

    await loadDashboardData();
  } else if (view === 'project') {
    const projectId = params.projectId;
    
    // Leave previous room if switching
    if (activeProject && activeProject.id !== projectId) {
      socketService.leaveProject(activeProject.id);
    }

    document.getElementById('dashboard-view').classList.add('hidden');
    document.getElementById('project-view').classList.remove('hidden');

    await loadProjectDetails(projectId);
    socketService.joinProject(projectId);
  }
}

// ---------------- DATA LOADERS ----------------
async function loadDashboardData() {
  try {
    // Fetch projects
    projects = await api.getProjects();
    ui.renderProjectsList(projects, null, (id) => navigateTo('project', { projectId: id }));

    // Fetch user notifications
    notifications = await api.getNotifications();
    ui.renderNotifications(notifications, handleNotificationClick);

    // Fetch all user's assigned tasks across all projects
    const allTasks = [];
    const pendingTasks = [];
    let completedCount = 0;

    for (const proj of projects) {
      const details = await api.getProjectDetails(proj.id);
      if (details.tasks) {
        details.tasks.forEach(t => {
          if (t.assigneeId === currentUser.id) {
            allTasks.push(t);
            if (t.status === 'done') {
              completedCount++;
            } else {
              pendingTasks.push(t);
            }
          }
        });
      }
    }

    // Render stats
    document.getElementById('stat-pending').textContent = pendingTasks.length;
    document.getElementById('stat-completed').textContent = completedCount;

    // Render my tasks list
    ui.renderMyTasks(pendingTasks, projects, openTaskDetails);

  } catch (err) {
    showToast(err.message || 'Error loading dashboard data');
  }
}

async function loadProjectDetails(projectId) {
  try {
    const details = await api.getProjectDetails(projectId);
    activeProject = { id: details.id, name: details.name, description: details.description };
    activeProjectDetails = details;

    document.getElementById('header-project-name').textContent = details.name;
    document.getElementById('board-name').textContent = details.name;
    document.getElementById('board-description').textContent = details.description || 'No description provided.';
    
    // Render sidebar highlight
    projects = await api.getProjects();
    ui.renderProjectsList(projects, projectId, (id) => navigateTo('project', { projectId: id }));

    // Render board components
    ui.renderProjectMembers(details.memberDetails);
    ui.renderBoard(details.tasks, details.memberDetails, openTaskDetails, handleTaskStatusChange);

    // Fetch notifications in background
    notifications = await api.getNotifications();
    ui.renderNotifications(notifications, handleNotificationClick);

  } catch (err) {
    showToast('Failed to load project board');
    navigateTo('dashboard');
  }
}

// ---------------- EVENT HANDLERS ----------------

// Notification selection actions
async function handleNotificationClick(notif) {
  try {
    if (!notif.read) {
      await api.markNotificationRead(notif.id);
      notifications = notifications.map(n => n.id === notif.id ? { ...n, read: true } : n);
      ui.renderNotifications(notifications, handleNotificationClick);
    }
    
    // Close notifications panel
    document.getElementById('notification-dropdown').classList.add('hidden');

    if (notif.projectId) {
      if (!activeProject || activeProject.id !== notif.projectId) {
        await navigateTo('project', { projectId: notif.projectId });
      }

      if (notif.taskId) {
        // Wait briefly for board rendering, then open card details
        setTimeout(async () => {
          if (activeProjectDetails && activeProjectDetails.tasks) {
            const task = activeProjectDetails.tasks.find(t => t.id === notif.taskId);
            if (task) openTaskDetails(task);
          }
        }, 300);
      }
    }
  } catch (err) {
    showToast('Error opening notification target');
  }
}

// Inline update / move cards
async function handleTaskStatusChange(taskId, newStatus) {
  try {
    await api.updateTask(taskId, { status: newStatus });
    // Local update to avoid full refresh delay if needed, though Socket will broadcast it
    if (activeProjectDetails) {
      activeProjectDetails.tasks = activeProjectDetails.tasks.map(t => 
        t.id === taskId ? { ...t, status: newStatus } : t
      );
      ui.renderBoard(activeProjectDetails.tasks, activeProjectDetails.memberDetails, openTaskDetails, handleTaskStatusChange);
    }
  } catch (err) {
    showToast('Error updating task location');
  }
}

// Open Task Details Modal
async function openTaskDetails(task) {
  activeTask = task;
  
  // Set modal fields
  document.getElementById('task-modal-title').value = task.title;
  document.getElementById('task-modal-description').value = task.description || '';
  document.getElementById('task-meta-status').value = task.status;
  document.getElementById('task-meta-priority').value = task.priority;
  document.getElementById('task-meta-duedate').value = task.dueDate ? task.dueDate.split('T')[0] : '';

  // Setup assignee list
  const assigneeSelect = document.getElementById('task-meta-assignee');
  assigneeSelect.innerHTML = '<option value="">Unassigned</option>';
  
  // Need to make sure project details members are loaded
  let membersList = [];
  if (activeProjectDetails && activeProjectDetails.id === task.projectId) {
    membersList = activeProjectDetails.memberDetails;
  } else {
    // Fetch members if not on active board view
    const pDetails = await api.getProjectDetails(task.projectId);
    membersList = pDetails.memberDetails;
  }

  membersList.forEach(m => {
    const opt = document.createElement('option');
    opt.value = m.id;
    opt.textContent = m.name;
    if (task.assigneeId === m.id) opt.selected = true;
    assigneeSelect.appendChild(opt);
  });

  // Hide Save Desc button initially
  document.getElementById('save-task-desc-btn').classList.remove('show');

  // Load comments
  activeTaskComments = [];
  ui.renderCommentsList([], currentUser.id);
  
  try {
    activeTaskComments = await api.getComments(task.id);
    ui.renderCommentsList(activeTaskComments, currentUser.id);
  } catch (err) {
    console.error('Error fetching comments', err);
  }

  modal.open('task-modal');
}

// Inline auto-save for task details
async function saveTaskDetailsField(field, value) {
  if (!activeTask) return;
  try {
    const updates = { [field]: value };
    const updated = await api.updateTask(activeTask.id, updates);
    activeTask = updated;
    
    // Update local list
    if (activeProjectDetails && activeProjectDetails.id === activeTask.projectId) {
      activeProjectDetails.tasks = activeProjectDetails.tasks.map(t => 
        t.id === activeTask.id ? updated : t
      );
      ui.renderBoard(activeProjectDetails.tasks, activeProjectDetails.memberDetails, openTaskDetails, handleTaskStatusChange);
    }
  } catch (err) {
    showToast('Failed to auto-save field');
  }
}

// ---------------- WS SOCKET LISTENERS ----------------
function setupSocketListeners() {
  socketService.on('notification', (notif) => {
    notifications.unshift(notif);
    ui.renderNotifications(notifications, handleNotificationClick);
    
    // Trigger desktop-like live Toast alert
    showToast(notif.content, {
      read: false,
      onClick: () => handleNotificationClick(notif)
    });
  });

  socketService.on('board-update', ({ projectId }) => {
    if (activeProject && projectId === activeProject.id) {
      loadProjectDetails(projectId);
    }
  });

  socketService.on('new-comment', ({ taskId, comment }) => {
    if (activeTask && activeTask.id === taskId) {
      activeTaskComments.push(comment);
      ui.renderCommentsList(activeTaskComments, currentUser.id);
    }
  });

  socketService.on('members-updated', ({ projectId }) => {
    if (activeProject && projectId === activeProject.id) {
      loadProjectDetails(projectId);
    }
  });

  socketService.on('active-users', ({ projectId, users }) => {
    if (activeProject && projectId === activeProject.id) {
      ui.renderActiveUsers(users, currentUser.id);
    }
  });
}

// ---------------- INITIALIZATION & BINDINGS ----------------
async function initializeApp() {
  // Check token
  const token = auth.getToken();
  if (token) {
    try {
      currentUser = await api.getMe();
      showApp();
    } catch (err) {
      auth.clearToken();
      showAuth();
    }
  } else {
    showAuth();
  }

  // Register UI triggers
  bindGlobalEvents();
}

function showAuth() {
  document.getElementById('auth-screen').classList.remove('hidden');
  document.getElementById('app-screen').classList.add('hidden');
  socketService.disconnect();
}

function showApp() {
  document.getElementById('auth-screen').classList.add('hidden');
  document.getElementById('app-screen').classList.remove('hidden');

  // Set Profile Avatar initials
  const initials = currentUser.name.split(' ').map(n => n[0]).join('').substring(0, 2).toUpperCase();
  document.getElementById('user-avatar').textContent = initials;
  document.getElementById('user-profile-name').textContent = currentUser.name;
  document.getElementById('user-profile-username').textContent = `@${currentUser.username}`;

  // Start Realtime Sockets
  socketService.connect(auth.getToken());
  setupSocketListeners();

  // Go to default dashboard
  navigateTo('dashboard');
}

function bindGlobalEvents() {
  // 1. Auth screen switches
  document.getElementById('go-to-signup').addEventListener('click', (e) => {
    e.preventDefault();
    document.getElementById('login-form').classList.add('hidden');
    document.getElementById('signup-form').classList.remove('hidden');
    document.getElementById('auth-title').textContent = 'Create Account';
    document.getElementById('auth-subtitle').textContent = 'Get started in seconds.';
  });

  document.getElementById('go-to-login').addEventListener('click', (e) => {
    e.preventDefault();
    document.getElementById('signup-form').classList.add('hidden');
    document.getElementById('login-form').classList.remove('hidden');
    document.getElementById('auth-title').textContent = 'Welcome Back';
    document.getElementById('auth-subtitle').textContent = 'Collaborate in real-time with your team.';
  });

  // 2. Auth Submissions
  document.getElementById('login-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const userVal = document.getElementById('login-username').value;
    const passVal = document.getElementById('login-password').value;

    try {
      currentUser = await api.login(userVal, passVal);
      showApp();
    } catch (err) {
      showToast(err.message || 'Login failed');
    }
  });

  document.getElementById('signup-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const nameVal = document.getElementById('signup-name').value;
    const userVal = document.getElementById('signup-username').value;
    const passVal = document.getElementById('signup-password').value;

    if (passVal.length < 6) {
      showToast('Password must be at least 6 characters');
      return;
    }

    try {
      currentUser = await api.register(userVal, passVal, nameVal);
      showApp();
    } catch (err) {
      showToast(err.message || 'Registration failed');
    }
  });

  // 3. User Menu dropdown toggles
  const profileBtn = document.getElementById('profile-btn');
  const profileDropdown = document.getElementById('profile-dropdown');
  profileBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    profileDropdown.classList.toggle('hidden');
    document.getElementById('notification-dropdown').classList.add('hidden');
  });

  const notificationBtn = document.getElementById('notification-btn');
  const notificationDropdown = document.getElementById('notification-dropdown');
  notificationBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    notificationDropdown.classList.toggle('hidden');
    profileDropdown.classList.add('hidden');
  });

  // Close dropdowns on outside window clicks
  window.addEventListener('click', () => {
    profileDropdown.classList.add('hidden');
    notificationDropdown.classList.add('hidden');
  });

  // 4. Mark all read button
  document.getElementById('mark-all-read-btn').addEventListener('click', async (e) => {
    e.stopPropagation();
    try {
      await api.markAllNotificationsRead();
      notifications = notifications.map(n => ({ ...n, read: true }));
      ui.renderNotifications(notifications, handleNotificationClick);
    } catch (err) {
      showToast('Failed to mark all read');
    }
  });

  // 5. Logout Button
  document.getElementById('logout-btn').addEventListener('click', () => {
    auth.clearToken();
    showAuth();
  });

  // 6. Navigation Buttons
  document.getElementById('nav-dashboard-btn').addEventListener('click', () => {
    navigateTo('dashboard');
  });

  // 7. Modals Open triggers
  document.getElementById('open-create-project-btn').addEventListener('click', () => modal.open('create-project-modal'));
  document.getElementById('dash-create-project-btn').addEventListener('click', () => modal.open('create-project-modal'));
  
  document.getElementById('invite-member-btn').addEventListener('click', () => {
    document.getElementById('invite-username-input').value = '';
    modal.open('invite-member-modal');
  });

  // Close triggers
  document.querySelectorAll('.close-modal-btn').forEach(btn => {
    btn.addEventListener('click', () => modal.closeAll());
  });

  // Close modals on escape key
  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') modal.closeAll();
  });

  // 8. Submit Project Form
  document.getElementById('create-project-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const name = document.getElementById('project-name-input').value;
    const desc = document.getElementById('project-desc-input').value;

    try {
      const proj = await api.createProject(name, desc);
      modal.closeAll();
      e.target.reset();
      showToast(`Board "${proj.name}" created!`);
      // Route immediately
      navigateTo('project', { projectId: proj.id });
    } catch (err) {
      showToast(err.message || 'Error creating project');
    }
  });

  // 9. Submit Invite Form
  document.getElementById('invite-member-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const username = document.getElementById('invite-username-input').value;

    try {
      await api.inviteMember(activeProject.id, username);
      modal.closeAll();
      e.target.reset();
      showToast(`User @${username} invited successfully!`);
      // Sockets will trigger refresh
    } catch (err) {
      showToast(err.message || 'Error inviting member');
    }
  });

  // 10. Task Modal Auto-saving Triggers
  const taskTitleEl = document.getElementById('task-modal-title');
  taskTitleEl.addEventListener('blur', () => {
    if (activeTask && taskTitleEl.value.trim() && taskTitleEl.value !== activeTask.title) {
      saveTaskDetailsField('title', taskTitleEl.value.trim());
    }
  });

  const taskDescEl = document.getElementById('task-modal-description');
  const taskSaveDescBtn = document.getElementById('save-task-desc-btn');
  taskDescEl.addEventListener('input', () => {
    taskSaveDescBtn.classList.add('show');
  });
  taskSaveDescBtn.addEventListener('click', () => {
    saveTaskDetailsField('description', taskDescEl.value.trim());
    taskSaveDescBtn.classList.remove('show');
  });

  document.getElementById('task-meta-assignee').addEventListener('change', (e) => {
    saveTaskDetailsField('assigneeId', e.target.value || null);
  });

  document.getElementById('task-meta-status').addEventListener('change', (e) => {
    saveTaskDetailsField('status', e.target.value);
  });

  document.getElementById('task-meta-priority').addEventListener('change', (e) => {
    saveTaskDetailsField('priority', e.target.value);
  });

  document.getElementById('task-meta-duedate').addEventListener('change', (e) => {
    saveTaskDetailsField('dueDate', e.target.value || null);
  });

  // Delete Task
  document.getElementById('delete-task-btn').addEventListener('click', async () => {
    if (!activeTask) return;
    if (confirm('Are you sure you want to delete this task?')) {
      try {
        await api.deleteTask(activeTask.id);
        modal.closeAll();
        showToast('Task deleted successfully');
      } catch (err) {
        showToast('Failed to delete task');
      }
    }
  });

  // Submit Comments
  document.getElementById('comment-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const commentInput = document.getElementById('comment-text-input');
    const content = commentInput.value;

    if (!content.trim() || !activeTask) return;

    try {
      const comment = await api.createComment(activeTask.id, content);
      commentInput.value = '';
      activeTaskComments.push(comment);
      ui.renderCommentsList(activeTaskComments, currentUser.id);
    } catch (err) {
      showToast('Failed to add comment');
    }
  });

  // Add Task Button (Quick append a placeholder and edit immediately)
  document.getElementById('add-task-btn').addEventListener('click', async () => {
    if (!activeProject) return;
    try {
      const task = await api.createTask(activeProject.id, {
        title: 'New Task',
        description: '',
        priority: 'medium',
        dueDate: null,
        assigneeId: null
      });
      // Sockets will trigger load, let's open it
      openTaskDetails(task);
    } catch (err) {
      showToast('Error creating new task');
    }
  });
}

// Run app init
window.addEventListener('DOMContentLoaded', initializeApp);
