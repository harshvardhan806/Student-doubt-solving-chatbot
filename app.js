/* ═══════════════════════════════════════════════════════════════════════════
   AI Tutor — Chat Application
   ═══════════════════════════════════════════════════════════════════════════ */

// ─── State ────────────────────────────────────────────────────────────────────
const state = {
  conversations: [],       // { id, title, messages, subject, level, model }
  activeConversationId: null,
  isStreaming: false,
  pendingAttachments: [],  // { type: 'image'|'file', name, size, data, content }
};

// ─── DOM References ──────────────────────────────────────────────────────────
const $ = (sel) => document.querySelector(sel);
const messagesEl        = $('#messages');
const chatContainer     = $('#chatContainer');
const userInput         = $('#userInput');
const sendBtn           = $('#sendBtn');
const newChatBtn        = $('#newChatBtn');
const subjectGroup      = $('#subjectGroup');
const levelGroup        = $('#levelGroup');
const modelSelect       = $('#modelSelect');
const historyList       = $('#historyList');
const sidebar           = $('#sidebar');
const sidebarOverlay    = $('#sidebarOverlay');
const hamburgerBtn      = $('#hamburgerBtn');
const welcome           = $('#welcome');
const fileInput         = $('#fileInput');
const attachBtn         = $('#attachBtn');
const recordBtn         = $('#recordBtn');
const attachmentPreview = $('#attachmentPreview');
const recordingOverlay  = $('#recordingOverlay');
const recordingTimer    = $('#recordingTimer');
const recordCancelBtn   = $('#recordCancelBtn');
const recordStopBtn     = $('#recordStopBtn');

// ─── Helpers ──────────────────────────────────────────────────────────────────
function generateId() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
}

function getActiveSelection(group) {
  const active = group.querySelector('.option-btn.active');
  return active ? active.dataset.value : null;
}

function getConversation() {
  return state.conversations.find(c => c.id === state.activeConversationId);
}

function scrollToBottom() {
  requestAnimationFrame(() => {
    chatContainer.scrollTop = chatContainer.scrollHeight;
  });
}

function formatFileSize(bytes) {
  if (bytes < 1024) return bytes + ' B';
  if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + ' KB';
  return (bytes / (1024 * 1024)).toFixed(1) + ' MB';
}

// ─── Error Toast ──────────────────────────────────────────────────────────────
let errorTimeout;
function showError(msg) {
  let toast = document.querySelector('.error-toast');
  if (!toast) {
    toast = document.createElement('div');
    toast.className = 'error-toast';
    document.body.appendChild(toast);
  }
  toast.textContent = msg;
  toast.classList.add('visible');
  clearTimeout(errorTimeout);
  errorTimeout = setTimeout(() => toast.classList.remove('visible'), 5000);
}

// ─── Markdown Parser ──────────────────────────────────────────────────────────
function parseMarkdown(text) {
  if (!text) return '';

  // Escape HTML
  let html = text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');

  // Code blocks with language tag
  html = html.replace(/```(\w*)\n([\s\S]*?)```/g, (_, lang, code) => {
    const langLabel = lang || 'code';
    const id = 'code-' + generateId();
    return `<div class="code-block-wrapper"><div class="code-block-header"><span class="code-block-lang">${langLabel}</span><button class="code-copy-btn" data-target="${id}" onclick="copyCode(this)"><svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 01-2-2V4a2 2 0 012-2h9a2 2 0 012 2v1"/></svg>Copy</button></div><pre><code id="${id}">${code.trim()}</code></pre></div>`;
  });

  // Inline code (must come after code blocks)
  html = html.replace(/`([^`]+)`/g, '<code>$1</code>');

  // Headings
  html = html.replace(/^### (.+)$/gm, '<h3>$1</h3>');
  html = html.replace(/^## (.+)$/gm, '<h2>$1</h2>');
  html = html.replace(/^# (.+)$/gm, '<h1>$1</h1>');

  // Bold & Italic
  html = html.replace(/\*\*\*(.+?)\*\*\*/g, '<strong><em>$1</em></strong>');
  html = html.replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>');
  html = html.replace(/\*(.+?)\*/g, '<em>$1</em>');

  // Blockquotes
  html = html.replace(/^&gt; (.+)$/gm, '<blockquote>$1</blockquote>');

  // Horizontal rules
  html = html.replace(/^---$/gm, '<hr>');

  // Tables
  html = html.replace(/^(\|.+\|)\n(\|[-:| ]+\|)\n((?:\|.+\|\n?)*)/gm, (_, header, _sep, rows) => {
    const ths = header.split('|').filter(c => c.trim()).map(c => `<th>${c.trim()}</th>`).join('');
    const trs = rows.trim().split('\n').map(row => {
      const tds = row.split('|').filter(c => c.trim()).map(c => `<td>${c.trim()}</td>`).join('');
      return `<tr>${tds}</tr>`;
    }).join('');
    return `<table><thead><tr>${ths}</tr></thead><tbody>${trs}</tbody></table>`;
  });

  // Unordered lists
  html = html.replace(/^[\-\*] (.+)$/gm, '<li>$1</li>');
  html = html.replace(/((?:<li>.*<\/li>\n?)+)/g, '<ul>$1</ul>');

  // Ordered lists
  html = html.replace(/^\d+\. (.+)$/gm, '<li>$1</li>');
  html = html.replace(/<\/ul>\n?<ul>/g, '');

  // Links
  html = html.replace(/\[([^\]]+)\]\(([^)]+)\)/g, '<a href="$2" target="_blank" rel="noopener">$1</a>');

  // Paragraphs
  html = html.replace(/^(?!<[a-z/])(.*[^\s].*)$/gm, '<p>$1</p>');

  // Clean up double-wrapped
  html = html.replace(/<p><(h[123]|ul|ol|li|blockquote|table|div|hr|pre)/g, '<$1');
  html = html.replace(/<\/(h[123]|ul|ol|li|blockquote|table|div|hr|pre)><\/p>/g, '</$1>');

  return html;
}

// ─── Copy Code Helper ─────────────────────────────────────────────────────────
window.copyCode = function (btn) {
  const targetId = btn.dataset.target;
  const codeEl = document.getElementById(targetId);
  if (!codeEl) return;

  navigator.clipboard.writeText(codeEl.textContent).then(() => {
    btn.classList.add('copied');
    btn.innerHTML = `<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="20 6 9 17 4 12"/></svg>Copied!`;
    setTimeout(() => {
      btn.classList.remove('copied');
      btn.innerHTML = `<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 01-2-2V4a2 2 0 012-2h9a2 2 0 012 2v1"/></svg>Copy`;
    }, 2000);
  });
};

// ─── Render Messages ──────────────────────────────────────────────────────────
function renderMessages(conversation) {
  messagesEl.innerHTML = '';

  if (!conversation || conversation.messages.length === 0) {
    messagesEl.appendChild(createWelcome());
    return;
  }

  for (const msg of conversation.messages) {
    messagesEl.appendChild(createMessageEl(msg.role, msg.content, msg.images, msg.files));
  }
  scrollToBottom();
}

function createMessageEl(role, content, images, files) {
  const div = document.createElement('div');
  div.className = `message ${role}`;

  const avatarContent = role === 'user'
    ? 'U'
    : `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 2L2 7v10l10 5 10-5V7L12 2z"/><path d="M8 11l3 3 5-5"/></svg>`;

  let bodyContent = '';

  // Show images in user messages
  if (role === 'user' && images && images.length > 0) {
    bodyContent += '<div class="message-images">';
    for (const img of images) {
      bodyContent += `<img class="message-image" src="${img}" alt="Uploaded image">`;
    }
    bodyContent += '</div>';
  }

  // Show file labels in user messages
  if (role === 'user' && files && files.length > 0) {
    for (const f of files) {
      bodyContent += `<div class="message-file-label"><svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M14 2H6a2 2 0 00-2 2v16a2 2 0 002 2h12a2 2 0 002-2V8z"/><polyline points="14 2 14 8 20 8"/></svg>${escapeHtml(f)}</div>`;
    }
  }

  bodyContent += role === 'user' ? escapeHtml(content) : parseMarkdown(content);

  div.innerHTML = `
    <div class="message-avatar">${avatarContent}</div>
    <div class="message-content">
      <div class="message-role">${role === 'user' ? 'You' : 'AI Tutor'}</div>
      <div class="message-body">${bodyContent}</div>
    </div>
  `;
  return div;
}

function escapeHtml(text) {
  const div = document.createElement('div');
  div.textContent = text;
  return div.innerHTML;
}

function createWelcome() {
  const div = document.createElement('div');
  div.className = 'welcome';
  div.id = 'welcome';
  div.innerHTML = `
    <div class="welcome-icon">
      <svg width="56" height="56" viewBox="0 0 56 56" fill="none">
        <defs>
          <linearGradient id="welcomeGrad2" x1="0" y1="0" x2="56" y2="56">
            <stop offset="0%" stop-color="#a78bfa"/>
            <stop offset="50%" stop-color="#818cf8"/>
            <stop offset="100%" stop-color="#06b6d4"/>
          </linearGradient>
        </defs>
        <circle cx="28" cy="28" r="27" stroke="url(#welcomeGrad2)" stroke-width="2" fill="none" opacity="0.3"/>
        <path d="M28 8L8 18v20l20 10 20-10V18L28 8z" stroke="url(#welcomeGrad2)" stroke-width="1.5" fill="none"/>
        <path d="M20 28l5 5 11-11" stroke="url(#welcomeGrad2)" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" fill="none"/>
      </svg>
    </div>
    <h2 class="welcome-title">Hello! I'm your AI Tutor</h2>
    <p class="welcome-subtitle">I help you <strong>understand</strong> concepts, not just get answers. Pick a subject, set your level, and ask me anything!</p>
    <div class="welcome-hints">
      <button class="hint-card" data-prompt="Explain how photosynthesis works, step by step">
        <span class="hint-icon">🔬</span>
        <span class="hint-text">Explain photosynthesis step by step</span>
      </button>
      <button class="hint-card" data-prompt="Solve this: If 3x + 7 = 22, what is x? Show your work.">
        <span class="hint-icon">📐</span>
        <span class="hint-text">Solve 3x + 7 = 22</span>
      </button>
      <button class="hint-card" data-prompt="Explain recursion in programming with a simple example">
        <span class="hint-icon">💻</span>
        <span class="hint-text">Explain recursion with an example</span>
      </button>
      <button class="hint-card" data-prompt="Why is the sky blue? Explain it in a way that's easy to understand.">
        <span class="hint-icon">🌍</span>
        <span class="hint-text">Why is the sky blue?</span>
      </button>
    </div>
  `;
  div.querySelectorAll('.hint-card').forEach(card => {
    card.addEventListener('click', () => {
      const prompt = card.dataset.prompt;
      userInput.value = prompt;
      updateSendBtn();
      sendMessage();
    });
  });
  return div;
}

// ─── Chat History Sidebar ─────────────────────────────────────────────────────
function renderHistory() {
  historyList.innerHTML = '';

  if (state.conversations.length === 0) {
    historyList.innerHTML = '<div class="history-empty">No previous chats</div>';
    return;
  }

  for (const conv of [...state.conversations].reverse()) {
    const item = document.createElement('div');
    item.className = `history-item${conv.id === state.activeConversationId ? ' active' : ''}`;
    item.innerHTML = `
      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 15a2 2 0 01-2 2H7l-4 4V5a2 2 0 012-2h14a2 2 0 012 2z"/></svg>
      <span>${escapeHtml(conv.title)}</span>
    `;
    item.addEventListener('click', () => loadConversation(conv.id));
    historyList.appendChild(item);
  }
}

function updateConversationTitle(conv) {
  if (conv.messages.length > 0 && conv.title === 'New Chat') {
    const firstMsg = conv.messages.find(m => m.role === 'user');
    if (firstMsg) {
      conv.title = firstMsg.content.slice(0, 40) + (firstMsg.content.length > 40 ? '…' : '');
    }
  }
}

// ─── Conversation Management ──────────────────────────────────────────────────
function createConversation() {
  const conv = {
    id: generateId(),
    title: 'New Chat',
    messages: [],
    subject: getActiveSelection(subjectGroup) || 'general',
    level: getActiveSelection(levelGroup) || 'beginner',
    model: modelSelect.value,
  };
  state.conversations.push(conv);
  state.activeConversationId = conv.id;
  renderMessages(conv);
  renderHistory();
  saveState();
  return conv;
}

function loadConversation(id) {
  state.activeConversationId = id;
  const conv = getConversation();
  if (conv) {
    setActiveOption(subjectGroup, conv.subject);
    setActiveOption(levelGroup, conv.level);
    modelSelect.value = conv.model;
    renderMessages(conv);
  }
  renderHistory();
  closeSidebar();
}

function setActiveOption(group, value) {
  group.querySelectorAll('.option-btn').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.value === value);
  });
}

// ─── Persistence ──────────────────────────────────────────────────────────────
function saveState() {
  try {
    // Strip base64 image data from saved state to avoid quota issues
    const stripped = {
      ...state,
      conversations: state.conversations.map(conv => ({
        ...conv,
        messages: conv.messages.map(msg => ({
          ...msg,
          // Keep small images, strip large base64 data for localStorage
          images: msg.images ? msg.images.map(img =>
            img.length > 100000 ? '[image]' : img
          ) : undefined,
        })),
      })),
    };
    localStorage.setItem('ai-tutor-state', JSON.stringify(stripped));
  } catch (_) { /* silent — quota exceeded */ }
}

function loadState() {
  try {
    const saved = localStorage.getItem('ai-tutor-state');
    if (saved) {
      const parsed = JSON.parse(saved);
      state.conversations = parsed.conversations || [];
      state.activeConversationId = parsed.activeConversationId || null;
    }
  } catch (_) { /* silent */ }
}

// ─── Attachment Management ────────────────────────────────────────────────────
function addAttachment(attachment) {
  state.pendingAttachments.push(attachment);
  renderAttachmentPreviews();
  updateSendBtn();
}

function removeAttachment(index) {
  state.pendingAttachments.splice(index, 1);
  renderAttachmentPreviews();
  updateSendBtn();
}

function clearAttachments() {
  state.pendingAttachments = [];
  renderAttachmentPreviews();
}

function renderAttachmentPreviews() {
  attachmentPreview.innerHTML = '';

  state.pendingAttachments.forEach((att, i) => {
    const item = document.createElement('div');

    if (att.type === 'image') {
      item.className = 'attachment-item image-attachment';
      item.innerHTML = `
        <img src="${att.data}" alt="${escapeHtml(att.name)}">
        <button class="attachment-remove" title="Remove">✕</button>
      `;
    } else {
      item.className = 'attachment-item file-attachment';
      item.innerHTML = `
        <div class="file-attachment-icon">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M14 2H6a2 2 0 00-2 2v16a2 2 0 002 2h12a2 2 0 002-2V8z"/><polyline points="14 2 14 8 20 8"/></svg>
        </div>
        <div class="file-attachment-info">
          <div class="file-attachment-name">${escapeHtml(att.name)}</div>
          <div class="file-attachment-size">${formatFileSize(att.size)}</div>
        </div>
        <button class="attachment-remove" title="Remove" style="position:relative;top:0;right:0;opacity:1;">✕</button>
      `;
    }

    item.querySelector('.attachment-remove').addEventListener('click', () => removeAttachment(i));
    attachmentPreview.appendChild(item);
  });
}

// ─── File Upload Handler ──────────────────────────────────────────────────────
attachBtn.addEventListener('click', () => fileInput.click());

fileInput.addEventListener('change', async () => {
  const files = Array.from(fileInput.files);
  if (!files.length) return;

  for (const file of files) {
    const isImage = file.type.startsWith('image/');

    if (isImage) {
      // Read as base64 for client-side preview and API sending
      const reader = new FileReader();
      reader.onload = (e) => {
        addAttachment({
          type: 'image',
          name: file.name,
          size: file.size,
          data: e.target.result, // data:image/...;base64,...
        });
      };
      reader.readAsDataURL(file);
    } else {
      // Upload to server for text extraction
      const formData = new FormData();
      formData.append('file', file);

      try {
        const res = await fetch('/api/upload-file', { method: 'POST', body: formData });
        const data = await res.json();

        if (!res.ok) throw new Error(data.error || 'Upload failed');

        if (data.type === 'image') {
          addAttachment({
            type: 'image',
            name: data.name,
            size: data.size,
            data: data.data,
          });
        } else {
          addAttachment({
            type: 'file',
            name: data.name,
            size: data.size,
            content: data.content,
          });
        }
      } catch (err) {
        showError(`Failed to upload ${file.name}: ${err.message}`);
      }
    }
  }

  fileInput.value = '';
});

// ─── Voice Recording ──────────────────────────────────────────────────────────
let mediaRecorder = null;
let recordedChunks = [];
let recordingStartTime = null;
let timerInterval = null;

recordBtn.addEventListener('click', startRecording);
recordCancelBtn.addEventListener('click', cancelRecording);
recordStopBtn.addEventListener('click', stopRecording);

async function startRecording() {
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    mediaRecorder = new MediaRecorder(stream, { mimeType: 'audio/webm;codecs=opus' });
    recordedChunks = [];

    mediaRecorder.ondataavailable = (e) => {
      if (e.data.size > 0) recordedChunks.push(e.data);
    };

    mediaRecorder.start(100);
    recordingStartTime = Date.now();
    recordingOverlay.classList.add('active');
    recordBtn.classList.add('recording');

    // Timer
    updateRecordingTimer();
    timerInterval = setInterval(updateRecordingTimer, 1000);

  } catch (err) {
    showError('Microphone access denied. Please allow microphone access to record.');
    console.error('Recording error:', err);
  }
}

function updateRecordingTimer() {
  const elapsed = Math.floor((Date.now() - recordingStartTime) / 1000);
  const mins = Math.floor(elapsed / 60);
  const secs = elapsed % 60;
  recordingTimer.textContent = `${mins}:${secs.toString().padStart(2, '0')}`;
}

function cancelRecording() {
  if (mediaRecorder && mediaRecorder.state !== 'inactive') {
    mediaRecorder.stop();
    mediaRecorder.stream.getTracks().forEach(t => t.stop());
  }
  cleanupRecording();
}

async function stopRecording() {
  if (!mediaRecorder || mediaRecorder.state === 'inactive') return;

  return new Promise((resolve) => {
    mediaRecorder.onstop = async () => {
      cleanupRecording();

      const audioBlob = new Blob(recordedChunks, { type: 'audio/webm' });

      // Show transcribing indicator in the input area
      const indicator = document.createElement('div');
      indicator.className = 'transcribing-indicator';
      indicator.innerHTML = '<span class="transcribing-spinner"></span> Transcribing audio…';
      attachmentPreview.appendChild(indicator);

      try {
        const formData = new FormData();
        formData.append('audio', audioBlob, 'recording.webm');

        const res = await fetch('/api/transcribe', { method: 'POST', body: formData });
        const data = await res.json();

        if (!res.ok) throw new Error(data.error || 'Transcription failed');

        if (data.text) {
          // Append transcribed text to input
          const existing = userInput.value.trim();
          userInput.value = existing ? existing + ' ' + data.text : data.text;
          autoResize();
          updateSendBtn();
          userInput.focus();
        } else {
          showError('No speech detected. Please try again.');
        }
      } catch (err) {
        showError('Transcription failed: ' + err.message);
        console.error(err);
      } finally {
        indicator.remove();
      }

      resolve();
    };

    mediaRecorder.stop();
    mediaRecorder.stream.getTracks().forEach(t => t.stop());
  });
}

function cleanupRecording() {
  clearInterval(timerInterval);
  recordingOverlay.classList.remove('active');
  recordBtn.classList.remove('recording');
  recordingTimer.textContent = '0:00';
}

// ─── Send Message ─────────────────────────────────────────────────────────────
async function sendMessage() {
  const text = userInput.value.trim();
  const hasAttachments = state.pendingAttachments.length > 0;

  if ((!text && !hasAttachments) || state.isStreaming) return;

  let conv = getConversation();
  if (!conv) {
    conv = createConversation();
  }

  // Update conversation settings
  conv.subject = getActiveSelection(subjectGroup) || 'general';
  conv.level = getActiveSelection(levelGroup) || 'beginner';
  conv.model = modelSelect.value;

  // Build the message content
  const attachments = [...state.pendingAttachments];
  const imageDataUrls = attachments.filter(a => a.type === 'image').map(a => a.data);
  const fileAttachments = attachments.filter(a => a.type === 'file');
  const fileNames = fileAttachments.map(a => a.name);

  // Build text content with file contents prepended
  let fullText = text;
  if (fileAttachments.length > 0) {
    const fileContexts = fileAttachments.map(f =>
      `📎 File: ${f.name}\n\`\`\`\n${f.content}\n\`\`\``
    ).join('\n\n');
    fullText = fileContexts + (text ? '\n\n' + text : '\n\nPlease analyze this file and help me understand it.');
  }

  if (!fullText && imageDataUrls.length > 0) {
    fullText = 'Please analyze this image and explain what you see. Help me understand any educational content in it.';
  }

  // Add user message to conversation
  const userMsg = {
    role: 'user',
    content: fullText,
    images: imageDataUrls.length > 0 ? imageDataUrls : undefined,
    files: fileNames.length > 0 ? fileNames : undefined,
  };
  conv.messages.push(userMsg);
  updateConversationTitle(conv);
  renderMessages(conv);
  renderHistory();

  userInput.value = '';
  userInput.style.height = 'auto';
  clearAttachments();
  updateSendBtn();

  // Create assistant placeholder
  const assistantMsg = { role: 'assistant', content: '' };
  conv.messages.push(assistantMsg);

  const assistantEl = createMessageEl('assistant', '');
  const bodyEl = assistantEl.querySelector('.message-body');
  bodyEl.innerHTML = `<div class="typing-indicator"><span class="typing-dot"></span><span class="typing-dot"></span><span class="typing-dot"></span></div>`;
  messagesEl.appendChild(assistantEl);
  scrollToBottom();

  state.isStreaming = true;
  sendBtn.disabled = true;

  try {
    // Build API messages — include images for vision
    const apiMsgs = conv.messages.slice(0, -1).map(m => {
      const msg = { role: m.role, content: m.content };
      if (m.images && m.images.length > 0 && m.images[0] !== '[image]') {
        msg.images = m.images;
      }
      return msg;
    });

    const response = await fetch('/api/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        messages: apiMsgs,
        model: conv.model,
        subject: conv.subject,
        level: conv.level,
      }),
    });

    if (!response.ok) {
      const err = await response.json().catch(() => ({ error: 'Unknown error' }));
      throw new Error(err.error || `Server returned ${response.status}`);
    }

    // Read SSE stream
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    let fullContent = '';

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;

      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split('\n');
      buffer = lines.pop() || '';

      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed || !trimmed.startsWith('data: ')) continue;

        const data = trimmed.slice(6);
        if (data === '[DONE]') continue;

        try {
          const parsed = JSON.parse(data);
          const delta = parsed.choices?.[0]?.delta?.content;
          if (delta) {
            fullContent += delta;
            bodyEl.innerHTML = parseMarkdown(fullContent) + '<span class="stream-cursor"></span>';
            scrollToBottom();
          }
        } catch (_) { /* skip malformed chunks */ }
      }
    }

    // Final render
    assistantMsg.content = fullContent;
    bodyEl.innerHTML = parseMarkdown(fullContent);
    scrollToBottom();

  } catch (err) {
    console.error('Chat error:', err);
    showError(err.message);
    conv.messages.pop();
    assistantEl.remove();
  } finally {
    state.isStreaming = false;
    updateSendBtn();
    saveState();
  }
}

// ─── Input Handling ───────────────────────────────────────────────────────────
function updateSendBtn() {
  const hasText = userInput.value.trim().length > 0;
  const hasAttachments = state.pendingAttachments.length > 0;
  sendBtn.disabled = (!hasText && !hasAttachments) || state.isStreaming;
}

function autoResize() {
  userInput.style.height = 'auto';
  userInput.style.height = Math.min(userInput.scrollHeight, 160) + 'px';
}

userInput.addEventListener('input', () => {
  updateSendBtn();
  autoResize();
});

userInput.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && !e.shiftKey) {
    e.preventDefault();
    sendMessage();
  }
});

sendBtn.addEventListener('click', sendMessage);

// ─── Drag & Drop ──────────────────────────────────────────────────────────────
const mainEl = document.getElementById('main');
mainEl.addEventListener('dragover', (e) => {
  e.preventDefault();
  mainEl.style.outline = '2px dashed var(--accent-start)';
  mainEl.style.outlineOffset = '-8px';
});

mainEl.addEventListener('dragleave', () => {
  mainEl.style.outline = '';
  mainEl.style.outlineOffset = '';
});

mainEl.addEventListener('drop', (e) => {
  e.preventDefault();
  mainEl.style.outline = '';
  mainEl.style.outlineOffset = '';

  const files = Array.from(e.dataTransfer.files);
  if (!files.length) return;

  // Simulate file input
  const dt = new DataTransfer();
  files.forEach(f => dt.items.add(f));
  fileInput.files = dt.files;
  fileInput.dispatchEvent(new Event('change'));
});

// ─── Paste Images ─────────────────────────────────────────────────────────────
userInput.addEventListener('paste', (e) => {
  const items = Array.from(e.clipboardData?.items || []);
  for (const item of items) {
    if (item.type.startsWith('image/')) {
      e.preventDefault();
      const file = item.getAsFile();
      const reader = new FileReader();
      reader.onload = (ev) => {
        addAttachment({
          type: 'image',
          name: 'pasted-image.png',
          size: file.size,
          data: ev.target.result,
        });
      };
      reader.readAsDataURL(file);
      break;
    }
  }
});

// ─── Option Groups ────────────────────────────────────────────────────────────
function initOptionGroup(group) {
  group.querySelectorAll('.option-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      group.querySelectorAll('.option-btn').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
    });
  });
}

initOptionGroup(subjectGroup);
initOptionGroup(levelGroup);

// ─── New Chat ─────────────────────────────────────────────────────────────────
newChatBtn.addEventListener('click', () => {
  clearAttachments();
  createConversation();
  userInput.focus();
  closeSidebar();
});

// ─── Mobile Sidebar ───────────────────────────────────────────────────────────
function openSidebar() {
  sidebar.classList.add('open');
  sidebarOverlay.classList.add('open');
}

function closeSidebar() {
  sidebar.classList.remove('open');
  sidebarOverlay.classList.remove('open');
}

hamburgerBtn.addEventListener('click', openSidebar);
sidebarOverlay.addEventListener('click', closeSidebar);

// ─── Hint Cards (initial page) ────────────────────────────────────────────────
document.querySelectorAll('.hint-card').forEach(card => {
  card.addEventListener('click', () => {
    const prompt = card.dataset.prompt;
    userInput.value = prompt;
    updateSendBtn();
    sendMessage();
  });
});

// ─── Init ─────────────────────────────────────────────────────────────────────
loadState();

if (state.activeConversationId) {
  const conv = getConversation();
  if (conv) {
    setActiveOption(subjectGroup, conv.subject);
    setActiveOption(levelGroup, conv.level);
    modelSelect.value = conv.model;
    renderMessages(conv);
  }
}
renderHistory();
userInput.focus();
