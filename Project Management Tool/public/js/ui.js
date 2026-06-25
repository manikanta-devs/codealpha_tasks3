// Synergy UI rendering engine

// Helper: Generate Avatar HTML
export function getAvatarHtml(name, color) {
  const initials = name
    .split(' ')
    .map(part => part[0])
    .join('')
    .substring(0, 2)
    .toUpperCase();
  return `<span class="avatar-circle" style="background: ${color || 'var(--primary)'}" title="${name}">${initials}</span>`;
}

// Format Date string to human readable format
export function formatDate(dateString) {
  if (!dateString) return '';
  const date = new Date(dateString);
  return date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

// Modal helper controls
export const modal = {
  open(modalId) {
    const el = document.getElementById(modalId);
    if (el) el.classList.remove('hidden');
  },
  close(modalId) {
    const el = document.getElementById(modalId);
    if (el) el.classList.add('hidden');
  },
  closeAll() {
    document.querySelectorAll('.modal-overlay').forEach(el => el.classList.add('hidden'));
  }
};

// Toast notification helper
export function showToast(content, details = {}) {
  const container = document.getElementById('toast-container');
  if (!container) return;

  const toast = document.createElement('div');
  toast.className = 'toast glass-panel';
  if (!details.read) toast.classList.add('toast-unread');

  toast.innerHTML = `
    <div class="toast-body">${content}</div>
    <button class="toast-close">&times;</button>
  `;

  // Click on toast routes user
  if (details.onClick) {
    toast.style.cursor = 'pointer';
    toast.addEventListener('click', (e) => {
      if (!e.target.classList.contains('toast-close')) {
        details.onClick();
        toast.remove();
      }
    });
  }

  toast.querySelector('.toast-close').addEventListener('click', (e) => {
    e.stopPropagation();
    toast.remove();
  });

  container.appendChild(toast);

  // Auto remove after 5 seconds
  setTimeout(() => {
    if (toast.parentElement) {
      toast.remove();
    }
  }, 5000);
}

// Core rendering methods
export const ui = {
  // Render sidebar project list
  renderProjectsList(projects, activeProjectId, onSelect) {
    const container = document.getElementById('projects-list');
    container.innerHTML = '';

    if (projects.length === 0) {
      container.innerHTML = '<p class="empty-state">No boards found</p>';
      return;
    }

    projects.forEach(project => {
      const btn = document.createElement('button');
      btn.className = `nav-item ${project.id === activeProjectId ? 'active' : ''}`;
      btn.innerHTML = `
        <svg class="nav-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
          <path d="M12 2L2 7l10 5 10-5-10-5zM2 17l10 5 10-5M2 12l10 5 10-5"/>
        </svg>
        <span>${project.name}</span>
      `;
      btn.addEventListener('click', () => onSelect(project.id));
      container.appendChild(btn);
    });
  },

  // Render online active users viewing a project
  renderActiveUsers(users, currentUserId) {
    const listEl = document.getElementById('active-users-avatars');
    const countEl = document.getElementById('active-users-count');
    const barEl = document.getElementById('active-users-bar');

    listEl.innerHTML = '';
    
    // Filter out duplicate active indicators and limit to 4 shown avatars
    const uniqueUsers = Array.from(new Map(users.map(u => [u.id, u])).values());
    const others = uniqueUsers.filter(u => u.id !== currentUserId);

    if (others.length === 0) {
      barEl.classList.add('hidden');
      return;
    }

    barEl.classList.remove('hidden');
    others.slice(0, 3).forEach(user => {
      listEl.innerHTML += getAvatarHtml(user.name, user.color);
    });

    if (others.length > 3) {
      countEl.textContent = `+${others.length - 3} online`;
    } else {
      countEl.textContent = 'active';
    }
  },

  // Render members of the project board
  renderProjectMembers(members) {
    const container = document.getElementById('board-members-list');
    container.innerHTML = '';
    
    members.forEach(member => {
      container.innerHTML += getAvatarHtml(member.name, member.color);
    });
  },

  // Render Kanban Board
  renderBoard(tasks, projectMembers, onCardClick, onStatusChange) {
    const statuses = ['todo', 'in_progress', 'in_review', 'done'];
    
    // Clear all columns
    statuses.forEach(status => {
      const lane = document.getElementById(`lane-${status}`);
      lane.innerHTML = '';
      document.getElementById(`count-${status}`).textContent = '0';
    });

    if (tasks.length === 0) {
      statuses.forEach(status => {
        const lane = document.getElementById(`lane-${status}`);
        lane.innerHTML = `<div class="empty-state">Drag tasks here</div>`;
      });
      return;
    }

    // Populate columns
    const columnsCount = { todo: 0, in_progress: 0, in_review: 0, done: 0 };

    tasks.forEach(task => {
      const lane = document.getElementById(`lane-${task.status}`);
      if (!lane) return;

      // Remove default empty state if there's a card
      if (columnsCount[task.status] === 0) {
        lane.innerHTML = '';
      }

      columnsCount[task.status]++;

      const card = document.createElement('div');
      card.className = 'task-card glass-panel';
      card.draggable = true;
      card.dataset.id = task.id;

      // Find assignee detail
      const assignee = projectMembers.find(m => m.id === task.assigneeId);
      const assigneeAvatar = assignee ? getAvatarHtml(assignee.name, assignee.color) : '';

      const dateHtml = task.dueDate 
        ? `<span class="task-card-date">
             <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
               <rect x="3" y="4" width="18" height="18" rx="2" ry="2"></rect>
               <line x1="16" y1="2" x2="16" y2="6"></line>
               <line x1="8" y1="2" x2="8" y2="6"></line>
               <line x1="3" y1="10" x2="21" y2="10"></line>
             </svg>
             ${formatDate(task.dueDate)}
           </span>`
        : '';

      card.innerHTML = `
        <h4>${task.title}</h4>
        <div class="task-card-meta">
          <span class="badge-priority ${task.priority}">${task.priority}</span>
          <div style="display:flex; align-items:center; gap:8px;">
            ${dateHtml}
            ${assigneeAvatar}
          </div>
        </div>
      `;

      // Card Drag & Drop Events
      card.addEventListener('dragstart', (e) => {
        card.classList.add('dragging');
        e.dataTransfer.setData('text/plain', task.id);
        e.dataTransfer.effectAllowed = 'move';
      });

      card.addEventListener('dragend', () => {
        card.classList.remove('dragging');
      });

      // Click opens details
      card.addEventListener('click', () => onCardClick(task));

      lane.appendChild(card);
    });

    // Update column counters
    statuses.forEach(status => {
      document.getElementById(`count-${status}`).textContent = columnsCount[status];
      
      // Hook lane dragover/drop
      const lane = document.getElementById(`lane-${status}`);
      const parentLane = lane.closest('.board-lane');

      parentLane.addEventListener('dragover', (e) => {
        e.preventDefault();
        parentLane.classList.add('drag-over');
      });

      parentLane.addEventListener('dragleave', () => {
        parentLane.classList.remove('drag-over');
      });

      parentLane.addEventListener('drop', (e) => {
        e.preventDefault();
        parentLane.classList.remove('drag-over');
        const taskId = e.dataTransfer.getData('text/plain');
        if (taskId) {
          onStatusChange(taskId, status);
        }
      });
    });
  },

  // Render My Assigned Tasks in Dashboard
  renderMyTasks(tasks, projects, onCardClick) {
    const container = document.getElementById('my-tasks-list');
    container.innerHTML = '';

    if (tasks.length === 0) {
      container.innerHTML = '<div class="empty-state">No pending tasks assigned to you.</div>';
      return;
    }

    tasks.forEach(task => {
      const project = projects.find(p => p.id === task.projectId);
      const projName = project ? project.name : 'Unknown Board';

      const card = document.createElement('div');
      card.className = 'dash-task-card glass-panel';
      card.innerHTML = `
        <div class="task-info">
          <h4>${task.title}</h4>
          <p>Board: ${projName}</p>
        </div>
        <div class="task-meta">
          <span class="badge-priority ${task.priority}">${task.priority}</span>
          <span class="badge-status">${task.status.replace('_', ' ')}</span>
          ${task.dueDate ? `<span class="task-card-date">${formatDate(task.dueDate)}</span>` : ''}
        </div>
      `;
      card.addEventListener('click', () => onCardClick(task));
      container.appendChild(card);
    });
  },

  // Render Comments List
  renderCommentsList(comments, currentUserId) {
    const container = document.getElementById('task-comments-list');
    container.innerHTML = '';

    if (comments.length === 0) {
      container.innerHTML = '<p class="empty-state">No comments yet. Start the conversation!</p>';
      return;
    }

    comments.forEach(comment => {
      const bubble = document.createElement('div');
      bubble.className = 'comment-bubble';

      const avatarHtml = comment.user 
        ? getAvatarHtml(comment.user.name, comment.user.color)
        : '<span class="avatar-circle">?</span>';

      bubble.innerHTML = `
        ${avatarHtml}
        <div class="comment-bubble-content">
          <div class="comment-author-meta">
            <span class="comment-author-name">${comment.user ? comment.user.name : 'Deleted User'}</span>
            <span class="comment-time">${new Date(comment.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span>
          </div>
          <div class="comment-text">${comment.content}</div>
        </div>
      `;

      container.appendChild(bubble);
    });

    // Scroll comment container to bottom
    container.scrollTop = container.scrollHeight;
  },

  // Render notifications dropdown list
  renderNotifications(notifications, onSelectNotification) {
    const container = document.getElementById('notification-list');
    const badge = document.getElementById('notification-badge');
    
    container.innerHTML = '';
    const unreadCount = notifications.filter(n => !n.read).length;

    if (unreadCount > 0) {
      badge.textContent = unreadCount;
      badge.classList.remove('hidden');
    } else {
      badge.classList.add('hidden');
    }

    if (notifications.length === 0) {
      container.innerHTML = '<div class="empty-state">No notifications yet.</div>';
      return;
    }

    // Render notifications sorted by date (newest first)
    notifications.sort((a,b) => new Date(b.createdAt) - new Date(a.createdAt)).forEach(n => {
      const item = document.createElement('div');
      item.className = `notification-item ${!n.read ? 'unread' : ''}`;
      
      const timeStr = new Date(n.createdAt).toLocaleDateString() + ' ' + 
                      new Date(n.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
      
      item.innerHTML = `
        <p>${n.content}</p>
        <span class="time">${timeStr}</span>
      `;

      item.addEventListener('click', () => onSelectNotification(n));
      container.appendChild(item);
    });
  }
};
