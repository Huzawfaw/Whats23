const express = require('express');
const router = express.Router();
const db = require('../db');
const { sendAdminReply } = require('../bot');

// ─── Stats ────────────────────────────────────────────────────────────────────
router.get('/stats', (req, res) => {
  const today = new Date().toISOString().slice(0,10);
  const totalConversations = db.conversations.count();
  const activeToday = db.conversations.count(c => c.last_message_at && c.last_message_at.slice(0,10) === today);
  const pendingAgents = db.conversations.count(c => c.status === 'pending');
  const openComplaints = db.complaints.count(c => c.status === 'open');
  const totalMessages = db.messages.count();
  const unread = db.conversations.count(c => c.is_read === 0);

  // Last 7 days trend
  const msgTrend = [];
  for (let i = 6; i >= 0; i--) {
    const d = new Date(); d.setDate(d.getDate() - i);
    const dateStr = d.toISOString().slice(0,10);
    const count = db.messages.count(m => m.timestamp && m.timestamp.slice(0,10) === dateStr);
    msgTrend.push({ date: dateStr, count });
  }

  res.json({ totalConversations, activeToday, pendingAgents, openComplaints, totalMessages, unread, msgTrend });
});

// ─── Conversations ────────────────────────────────────────────────────────────
router.get('/conversations', (req, res) => {
  const { status, search, page = 1, limit = 100 } = req.query;
  let convos = db.conversations.all();

  if (status && status !== 'all') convos = convos.filter(c => c.status === status);
  if (search) {
    const q = search.toLowerCase();
    convos = convos.filter(c => (c.phone||'').includes(q) || (c.contact_name||'').toLowerCase().includes(q));
  }

  // Sort by last_message_at desc
  convos.sort((a,b) => new Date(b.last_message_at||0) - new Date(a.last_message_at||0));

  // Attach last message
  convos = convos.map(c => {
    const msgs = db.messages.filter(m => m.conversation_id === c.id);
    const last = msgs.sort((a,b)=>new Date(b.timestamp)-new Date(a.timestamp))[0];
    return { ...c, last_message: last?.content || null, inbound_count: msgs.filter(m=>m.direction==='inbound').length };
  });

  const total = convos.length;
  const start = (Number(page)-1) * Number(limit);
  const paged = convos.slice(start, start + Number(limit));
  res.json({ conversations: paged, total, page: Number(page), pages: Math.ceil(total/Number(limit)) });
});

router.get('/conversations/:id', (req, res) => {
  const conv = db.conversations.get(req.params.id);
  if (!conv) return res.status(404).json({ error: 'Not found' });

  const messages = db.messages.filter(m => m.conversation_id === conv.id)
    .sort((a,b) => new Date(a.timestamp) - new Date(b.timestamp));
  const complaints = db.complaints.filter(c => c.conversation_id === conv.id)
    .sort((a,b) => new Date(b.created_at) - new Date(a.created_at));
  const notes = db.notes.filter(n => n.conversation_id === conv.id)
    .sort((a,b) => new Date(b.created_at) - new Date(a.created_at));

  db.conversations.update(conv.id, { is_read: 1 });
  res.json({ conversation: conv, messages, complaints, notes });
});

router.patch('/conversations/:id', (req, res) => {
  const { status, assigned_to, tags } = req.body;
  const fields = {};
  if (status !== undefined) fields.status = status;
  if (assigned_to !== undefined) fields.assigned_to = assigned_to;
  if (tags !== undefined) fields.tags = tags;
  if (!Object.keys(fields).length) return res.status(400).json({ error: 'No fields' });
  db.conversations.update(req.params.id, fields);
  res.json({ success: true });
});

// ─── Reply ────────────────────────────────────────────────────────────────────
router.post('/conversations/:id/reply', async (req, res) => {
  const { text, admin_name } = req.body;
  if (!text) return res.status(400).json({ error: 'text required' });
  const conv = db.conversations.get(req.params.id);
  if (!conv) return res.status(404).json({ error: 'Not found' });
  try {
    await sendAdminReply(conv.phone, text, admin_name);
    res.json({ success: true });
  } catch(e) {
    res.status(500).json({ error: e.message });
  }
});

// ─── Complaints ───────────────────────────────────────────────────────────────
router.get('/complaints', (req, res) => {
  const complaints = db.complaints.all().map(c => {
    const conv = c.conversation_id ? db.conversations.get(c.conversation_id) : null;
    return { ...c, contact_name: conv?.contact_name || null, phone: c.phone || conv?.phone };
  }).sort((a,b) => new Date(b.created_at) - new Date(a.created_at));
  res.json(complaints);
});

router.patch('/complaints/:id', (req, res) => {
  const { status, priority } = req.body;
  const fields = {};
  if (status) { fields.status = status; if (status==='resolved') fields.resolved_at = new Date().toISOString(); }
  if (priority) fields.priority = priority;
  db.complaints.update(req.params.id, fields);
  res.json({ success: true });
});

// ─── Quick Replies ────────────────────────────────────────────────────────────
router.get('/quick-replies', (req, res) => res.json(db.quickReplies.all()));

router.post('/quick-replies', (req, res) => {
  const { trigger_keyword, response_text } = req.body;
  if (!trigger_keyword || !response_text) return res.status(400).json({ error: 'Fields required' });
  const row = db.quickReplies.insert({ trigger_keyword, response_text, is_active: 1 });
  res.json({ id: row.id, success: true });
});

router.delete('/quick-replies/:id', (req, res) => {
  db.quickReplies.delete(req.params.id);
  res.json({ success: true });
});

// ─── Notes ────────────────────────────────────────────────────────────────────
router.post('/conversations/:id/notes', (req, res) => {
  const { note } = req.body;
  if (!note) return res.status(400).json({ error: 'note required' });
  db.notes.insert({ conversation_id: Number(req.params.id), note });
  res.json({ success: true });
});

module.exports = router;
