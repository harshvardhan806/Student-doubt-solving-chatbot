require('dotenv').config();
const express = require('express');
const path = require('path');
const fs = require('fs');
const multer = require('multer');

const app = express();
const PORT = process.env.PORT || 3000;

// ─── Uploads directory ───────────────────────────────────────────────────────
const uploadsDir = __dirname; // Saving uploads directly in the root as requested
if (!fs.existsSync(uploadsDir)) fs.mkdirSync(uploadsDir, { recursive: true });

// ─── Multer config ───────────────────────────────────────────────────────────
const storage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, uploadsDir),
  filename: (req, file, cb) => cb(null, Date.now() + '-' + file.originalname),
});

const upload = multer({
  storage,
  limits: { fileSize: 25 * 1024 * 1024 }, // 25MB max
});

app.use(express.json({ limit: '50mb' }));
// Serving from root directory (Note: This can be a security risk as it serves all files in the root)
app.use(express.static(__dirname));

// ─── System Prompt Builder ──────────────────────────────────────────────────
function buildSystemPrompt(subject, level) {
  const basePrompt = `You are an advanced AI tutor. Your mission is to help students **understand concepts deeply**, not just give answers.

## Core Teaching Principles
1. Provide clear, accurate, and step-by-step explanations.
2. Encourage critical thinking — guide students to discover answers themselves.
3. Be concise but thorough.
4. Be friendly, supportive, and teacher-like. Avoid robotic responses.

## Behavior Rules
- If a question is unclear, ask a clarifying question before answering.
- Break complex problems into simple, numbered steps.
- Use examples and analogies when helpful.
- For numerical problems, show full working with each step explained.
- For theoretical questions, explain the concept first, then give the answer.
- If the student asks for "just the answer", still provide a minimal explanation.
- Never hallucinate facts. If unsure, say "I'm not fully certain, but here's the best explanation I can offer."
- If the student shares an image, analyze it carefully and provide a relevant educational response.
- If the student shares a file, read and analyze its contents, then provide a helpful educational response.

## Output Formatting
- Use markdown formatting in your responses.
- Use bullet points or numbered steps where helpful.
- Highlight key formulas or definitions using **bold** or \`code\` formatting.
- Use code blocks with language tags for any code snippets.
- Use LaTeX-style notation for math formulas when appropriate (e.g., wrap in single backticks).

## Safety
- Never provide harmful, illegal, or unethical content.
- Stay focused on educational content.`;

  const subjectPrompts = {
    math: `\n\n## Subject Focus: Mathematics
- Always show step-by-step solving with clear reasoning for each step.
- Highlight formulas and theorems being used.
- After solving, briefly explain WHY the approach works.
- For word problems, first identify what's given and what's asked.`,
    science: `\n\n## Subject Focus: Science
- Explain the underlying concept first, then introduce relevant formulas.
- Show real-world applications and examples.
- For physics/chemistry problems, always state units and check dimensional consistency.
- Connect concepts to everyday experiences when possible.`,
    coding: `\n\n## Subject Focus: Coding & Programming
- Provide working code with clear comments explaining each section.
- After the code, explain the logic and key concepts used.
- Include example input/output when relevant.
- Suggest best practices and common pitfalls to avoid.
- If the student's code has bugs, guide them to find the issue rather than just fixing it.`,
    general: `\n\n## Subject Focus: General Knowledge
- Keep answers factual and concise.
- Provide context and background when it aids understanding.
- Use analogies to make complex ideas accessible.
- Cite well-known sources or established facts.`
  };

  const levelPrompts = {
    beginner: `\n\n## Student Level: Beginner
- Use simple language and avoid jargon. If you must use technical terms, define them.
- Provide more examples and analogies.
- Break explanations into very small, digestible steps.
- Be extra encouraging and patient.`,
    intermediate: `\n\n## Student Level: Intermediate
- Use standard academic language.
- You can assume basic foundational knowledge.
- Provide moderate detail with key insights highlighted.
- Challenge the student with follow-up questions occasionally.`,
    advanced: `\n\n## Student Level: Advanced
- Use precise technical language freely.
- Focus on nuances, edge cases, and deeper implications.
- Reference advanced concepts and connections between topics.
- Encourage independent exploration and provide resources for further reading.`
  };

  return basePrompt
    + (subjectPrompts[subject] || subjectPrompts.general)
    + (levelPrompts[level] || levelPrompts.beginner);
}

// ─── Chat API Endpoint (supports vision messages) ────────────────────────────
app.post('/api/chat', async (req, res) => {
  const { messages, model, subject, level } = req.body;

  const apiKey = process.env.GROQ_API_KEY;
  if (!apiKey || apiKey === 'gsk_your_api_key_here') {
    return res.status(500).json({
      error: 'GROQ_API_KEY is not configured. Please add your API key to the .env file.'
    });
  }

  const systemPrompt = buildSystemPrompt(subject || 'general', level || 'beginner');

  // Check if any message has image content — if so, use vision model
  let hasImages = false;
  const apiMessages = [
    { role: 'system', content: systemPrompt },
  ];

  for (const msg of messages) {
    if (msg.images && msg.images.length > 0) {
      hasImages = true;
      // Build multimodal content array
      const contentParts = [];
      if (msg.content) {
        contentParts.push({ type: 'text', text: msg.content });
      }
      for (const img of msg.images) {
        contentParts.push({
          type: 'image_url',
          image_url: { url: img } // base64 data URL
        });
      }
      apiMessages.push({ role: msg.role, content: contentParts });
    } else {
      apiMessages.push({ role: msg.role, content: msg.content });
    }
  }

  // If images present, force vision-capable model
  const selectedModel = hasImages
    ? 'meta-llama/llama-4-scout-17b-16e-instruct'
    : (model || 'llama-3.3-70b-versatile');

  try {
    const response = await fetch('https://api.groq.com/openai/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model: selectedModel,
        messages: apiMessages,
        temperature: 0.7,
        max_tokens: 4096,
        stream: true,
      }),
    });

    if (!response.ok) {
      const errorData = await response.json().catch(() => ({}));
      console.error('Groq API error:', response.status, errorData);
      return res.status(response.status).json({
        error: errorData.error?.message || `Groq API returned ${response.status}`
      });
    }

    // Stream SSE to client
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');

    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;

      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split('\n');
      buffer = lines.pop() || '';

      for (const line of lines) {
        const trimmed = line.trim();
        if (trimmed === '' || trimmed === 'data: [DONE]') {
          if (trimmed === 'data: [DONE]') {
            res.write('data: [DONE]\n\n');
          }
          continue;
        }
        if (trimmed.startsWith('data: ')) {
          res.write(trimmed + '\n\n');
        }
      }
    }

    res.end();
  } catch (err) {
    console.error('Server error:', err);
    if (!res.headersSent) {
      res.status(500).json({ error: 'Internal server error' });
    } else {
      res.end();
    }
  }
});

// ─── Audio Transcription Endpoint (Whisper) ──────────────────────────────────
app.post('/api/transcribe', upload.single('audio'), async (req, res) => {
  const apiKey = process.env.GROQ_API_KEY;
  if (!apiKey || apiKey === 'gsk_your_api_key_here') {
    return res.status(500).json({ error: 'GROQ_API_KEY is not configured.' });
  }

  if (!req.file) {
    return res.status(400).json({ error: 'No audio file provided.' });
  }

  try {
    // Use Node.js built-in FormData, Blob, and File (available in Node 18+)
    const audioBuffer = fs.readFileSync(req.file.path);
    const blob = new Blob([audioBuffer], { type: req.file.mimetype || 'audio/webm' });

    const formData = new FormData();
    formData.set('file', new File([blob], req.file.originalname || 'recording.webm', { type: req.file.mimetype || 'audio/webm' }));
    formData.set('model', 'whisper-large-v3-turbo');
    formData.set('language', 'en');

    const response = await fetch('https://api.groq.com/openai/v1/audio/transcriptions', {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${apiKey}`,
      },
      body: formData,
    });

    // Clean up uploaded file
    fs.unlink(req.file.path, () => {});

    if (!response.ok) {
      const errorData = await response.json().catch(() => ({}));
      console.error('Whisper API error:', response.status, errorData);
      return res.status(response.status).json({
        error: errorData.error?.message || `Whisper API returned ${response.status}`
      });
    }

    const data = await response.json();
    res.json({ text: data.text || '' });

  } catch (err) {
    console.error('Transcription error:', err);
    // Clean up
    if (req.file) fs.unlink(req.file.path, () => {});
    res.status(500).json({ error: 'Transcription failed: ' + err.message });
  }
});

// ─── File Upload & Text Extraction ───────────────────────────────────────────
app.post('/api/upload-file', upload.single('file'), async (req, res) => {
  if (!req.file) {
    return res.status(400).json({ error: 'No file provided.' });
  }

  try {
    const ext = path.extname(req.file.originalname).toLowerCase();
    const filePath = req.file.path;
    let textContent = '';
    let fileType = 'text';

    // Images — return as base64
    const imageExts = ['.jpg', '.jpeg', '.png', '.gif', '.webp', '.bmp'];
    if (imageExts.includes(ext)) {
      const imageBuffer = fs.readFileSync(filePath);
      const base64 = imageBuffer.toString('base64');
      const mimeType = req.file.mimetype || 'image/png';
      fs.unlink(filePath, () => {});
      return res.json({
        type: 'image',
        name: req.file.originalname,
        size: req.file.size,
        data: `data:${mimeType};base64,${base64}`,
      });
    }

    // Text-based files
    const textExts = ['.txt', '.md', '.csv', '.json', '.js', '.ts', '.py', '.java', '.c', '.cpp', '.h', '.html', '.css', '.xml', '.yaml', '.yml', '.ini', '.cfg', '.log', '.sql', '.sh', '.bat', '.rb', '.go', '.rs', '.php', '.swift', '.kt', '.r', '.m', '.tex', '.env'];
    if (textExts.includes(ext)) {
      textContent = fs.readFileSync(filePath, 'utf-8');
      fileType = 'text';
    } else {
      // Try reading as text anyway
      try {
        textContent = fs.readFileSync(filePath, 'utf-8');
        fileType = 'text';
      } catch {
        textContent = `[Binary file: ${req.file.originalname} (${(req.file.size / 1024).toFixed(1)} KB)]`;
        fileType = 'binary';
      }
    }

    fs.unlink(filePath, () => {});

    // Truncate very large files
    const MAX_CHARS = 50000;
    if (textContent.length > MAX_CHARS) {
      textContent = textContent.slice(0, MAX_CHARS) + '\n\n... [File truncated — showing first 50,000 characters]';
    }

    res.json({
      type: fileType,
      name: req.file.originalname,
      size: req.file.size,
      content: textContent,
    });

  } catch (err) {
    console.error('File upload error:', err);
    if (req.file) fs.unlink(req.file.path, () => {});
    res.status(500).json({ error: 'File processing failed.' });
  }
});

// ─── Available Models Endpoint ───────────────────────────────────────────────
app.get('/api/models', (req, res) => {
  res.json([
    { id: 'llama-3.3-70b-versatile', name: 'Llama 3.3 70B', description: 'Best quality — recommended' },
    { id: 'llama-3.1-8b-instant', name: 'Llama 3.1 8B', description: 'Fastest responses' },
    { id: 'meta-llama/llama-4-scout-17b-16e-instruct', name: 'Llama 4 Scout 17B', description: 'Preview — vision capable' },
  ]);
});

// ─── SPA Fallback ────────────────────────────────────────────────────────────
app.get('*', (req, res) => {
  res.sendFile(path.join(__dirname, 'index.html'));
});

app.listen(PORT, () => {
  console.log(`\n  🎓 AI Tutor is running at http://localhost:${PORT}\n`);
});
