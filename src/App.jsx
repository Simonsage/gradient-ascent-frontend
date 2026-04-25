import { useState, useRef, useEffect, useCallback } from 'react';
import ReactMarkdown from 'react-markdown';
import {
  Bot,
  User,
  Send,
  Trash2,
  Zap,
  Search,
  Calculator,
  FileText,
  X,
  PanelLeftOpen,
  PanelLeftClose,
  Plus,
  MessageSquare,
} from 'lucide-react';

const API_URL = import.meta.env.VITE_API_URL || 'http://localhost:8000';

function autoLink(text) {
  const urlRegex = /(\b(https?|ftp):\/\/[^\s<]+[^\s<.,;:!?)"'\]])/gi;
  return text.replace(urlRegex, (url) => `[${url}](${url})`);
}

function generateId() {
  return Date.now().toString(36) + Math.random().toString(36).substring(2, 8);
}

export default function App() {
  // ─── Conversation state ──────────────────────────
  const [messages, setMessages] = useState([]);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [toolInUse, setToolInUse] = useState(null);

  // ─── PDF state ────────────────────────────────────
  const [activeDocument, setActiveDocument] = useState(null);
  const [uploading, setUploading] = useState(false);

  // ─── Session & sidebar state ─────────────────────
  const [sessions, setSessions] = useState([]);
  const [currentSessionId, setCurrentSessionId] = useState(() => {
    return localStorage.getItem('gradient_ascent_session') || generateId();
  });
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [sessionLoading, setSessionLoading] = useState(true);

  const messagesEndRef = useRef(null);
  const fileInputRef = useRef(null);

  // ─── Scroll to bottom when messages change ────────
  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, loading]);

  // ─── Fetch session list ──────────────────────────
  const fetchSessions = useCallback(async () => {
    try {
      const res = await fetch(`${API_URL}/sessions`);
      if (res.ok) {
        const data = await res.json();
        setSessions(data);
      }
    } catch (e) {
      console.error('Failed to fetch sessions', e);
    }
  }, []);

  // ─── Load a specific session ─────────────────────
  const loadSession = async (sessionId) => {
    try {
      setSessionLoading(true);
      const res = await fetch(`${API_URL}/session/${sessionId}`);
      if (!res.ok) throw new Error('Session not found');
      const data = await res.json();
      setMessages(data.messages || []);
      setCurrentSessionId(sessionId);
      localStorage.setItem('gradient_ascent_session', sessionId);
    } catch (e) {
      console.error('Failed to load session', e);
    } finally {
      setSessionLoading(false);
    }
  };

  // ─── On mount: restore previous session or load existing ────
  useEffect(() => {
    const storedSession = localStorage.getItem('gradient_ascent_session');
    if (storedSession) {
      loadSession(storedSession);
    } else {
      setCurrentSessionId(generateId());
      setSessionLoading(false);
    }
    fetchSessions();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Refresh session list after every message exchange
  useEffect(() => {
    if (!sessionLoading && messages.length > 0) {
      fetchSessions();
    }
  }, [messages, sessionLoading, fetchSessions]);

  // ─── Send message ────────────────────────────────
  const handleSend = async () => {
    const query = input.trim();
    if (!query || loading) return;

    const userMsg = { role: 'user', content: query };
    setMessages((prev) => [...prev, userMsg]);
    setInput('');
    setLoading(true);

    if (/[\d]/.test(query) && /[*+\-/^%()]/.test(query)) {
      setToolInUse('calculator');
    } else {
      setToolInUse('web_search');
    }

    try {
      const body = { query, session_id: currentSessionId };
      if (activeDocument) {
        body.document_id = activeDocument.id;
      }

      const res = await fetch(`${API_URL}/chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      if (!res.ok) throw new Error(`Server error ${res.status}`);

      const data = await res.json();
      const botMsg = {
        role: 'assistant',
        content: data.answer,
        confidence: data.confidence,
      };
      setMessages((prev) => [...prev, botMsg]);
    } catch (err) {
      setMessages((prev) => [
        ...prev,
        { role: 'assistant', content: `**Error:** ${err.message}`, error: true },
      ]);
    } finally {
      setLoading(false);
      setToolInUse(null);
    }
  };

  // ─── PDF upload ────────────────────────────────────
  const handleFileUpload = async (e) => {
    const file = e.target.files[0];
    if (!file) return;

    setUploading(true);
    const formData = new FormData();
    formData.append('file', file);

    try {
      const res = await fetch(`${API_URL}/upload-pdf`, {
        method: 'POST',
        body: formData,
      });
      if (!res.ok) {
        const errData = await res.json();
        throw new Error(errData.detail || 'Upload failed');
      }
      const data = await res.json();
      setActiveDocument({ name: data.filename, id: data.document_id });
      setMessages((prev) => [
        ...prev,
        {
          role: 'assistant',
          content: `📄 PDF uploaded: **${data.filename}** (${data.chunks} chunks). You can now ask questions about it.`,
          system: true,
        },
      ]);
    } catch (err) {
      alert(`Upload error: ${err.message}`);
    } finally {
      setUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  // ─── Clear PDF context ────────────────────────────
  const clearDocument = () => {
    if (activeDocument) {
      fetch(`${API_URL}/clear-pdf?document_id=${activeDocument.id}`, { method: 'POST' }).catch(
        () => {}
      );
      setActiveDocument(null);
      setMessages((prev) => [
        ...prev,
        { role: 'assistant', content: '📄 PDF context cleared.', system: true },
      ]);
    }
  };

  // ─── Clear conversation (current session) ─────────
  const clearMemory = async () => {
    // Clear only the current session in the backend
    fetch(`${API_URL}/reset?session_id=${currentSessionId}`, { method: 'POST' }).catch(() => {});
    // Start a fresh session
    const newId = generateId();
    setCurrentSessionId(newId);
    localStorage.setItem('gradient_ascent_session', newId);
    setMessages([]);
    if (activeDocument) clearDocument();
    fetchSessions();
  };

  // ─── Start a brand‑new conversation ───────────────
  const newConversation = () => {
    const newId = generateId();
    setCurrentSessionId(newId);
    localStorage.setItem('gradient_ascent_session', newId);
    setMessages([]);
    if (activeDocument) clearDocument();
    fetchSessions();
  };

  const handleKeyDown = (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSend();
    }
  };

  // ─── Render ────────────────────────────────────────
  return (
    <div className="flex h-screen bg-gradient-to-br from-slate-50 to-blue-50">
      {/* ── Sidebar ────────────────────────────────── */}
      <div
        className={`${
          sidebarOpen ? 'w-72' : 'w-0'
        } transition-all duration-300 bg-white border-r border-gray-200 flex flex-col overflow-hidden`}
      >
        <div className="p-3 border-b border-gray-200 flex items-center justify-between">
          <h2 className="font-semibold text-gray-700">History</h2>
          <button
            onClick={newConversation}
            className="p-1 rounded-lg hover:bg-gray-100 transition"
            title="New conversation"
          >
            <Plus size={18} />
          </button>
        </div>
        <div className="flex-1 overflow-y-auto p-2 space-y-1">
          {sessions.length === 0 ? (
            <p className="text-sm text-gray-400 text-center mt-4">No past conversations.</p>
          ) : (
            sessions.map((session) => (
              <button
                key={session.session_id}
                onClick={() => loadSession(session.session_id)}
                className={`w-full text-left p-2 rounded-lg text-sm flex items-center gap-2 transition ${
                  session.session_id === currentSessionId
                    ? 'bg-indigo-50 text-indigo-700 font-medium'
                    : 'text-gray-600 hover:bg-gray-100'
                }`}
              >
                <MessageSquare size={14} className="flex-shrink-0" />
                <span className="truncate">{session.title}</span>
              </button>
            ))
          )}
        </div>
      </div>

      {/* ── Main Chat Area ─────────────────────────── */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Header */}
        <header className="flex items-center justify-between p-4 bg-white/80 backdrop-blur border-b border-gray-200">
          <div className="flex items-center gap-2">
            <button
              onClick={() => setSidebarOpen(!sidebarOpen)}
              className="p-2 rounded-lg hover:bg-gray-100 transition"
              title={sidebarOpen ? 'Close sidebar' : 'Open sidebar'}
            >
              {sidebarOpen ? <PanelLeftClose size={20} /> : <PanelLeftOpen size={20} />}
            </button>
            <div className="bg-indigo-600 text-white p-2 rounded-lg">
              <Bot size={24} />
            </div>
            <div>
              <h1 className="text-2xl font-bold text-gray-800">Gradient Ascent</h1>
              <p className="text-xs text-gray-500">AI Research Assistant</p>
            </div>
          </div>
          <div className="flex items-center gap-1">
            {/* PDF Upload */}
            <label
              className={`p-2 rounded-lg cursor-pointer transition ${
                uploading ? 'opacity-50' : 'hover:bg-gray-200 text-gray-500'
              }`}
              title="Upload PDF"
            >
              <FileText size={20} />
              <input
                ref={fileInputRef}
                type="file"
                accept="application/pdf"
                onChange={handleFileUpload}
                className="hidden"
                disabled={uploading}
              />
            </label>
            {/* Clear conversation */}
            <button
              onClick={clearMemory}
              className="p-2 rounded-lg hover:bg-gray-200 text-gray-500 transition"
              title="Clear conversation"
            >
              <Trash2 size={20} />
            </button>
          </div>
        </header>

        {/* Active document indicator */}
        {activeDocument && (
          <div className="flex items-center gap-2 bg-indigo-50 border-b border-indigo-200 px-4 py-1 text-sm">
            <FileText size={14} className="text-indigo-600" />
            <span className="font-medium text-indigo-700">{activeDocument.name}</span>
            <button onClick={clearDocument} className="ml-auto text-gray-400 hover:text-red-500">
              <X size={16} />
            </button>
          </div>
        )}

        {/* Chat Area */}
        <main className="flex-1 overflow-y-auto chat-scroll space-y-4 p-4 pr-2">
          {messages.length === 0 && !loading && !sessionLoading && (
            <div className="text-center text-gray-400 mt-20">
              <Zap className="mx-auto mb-2" size={40} />
              <p>
                Ask me anything — I can search the web, calculate, and remember context.
                Upload a PDF to ask questions about it.
              </p>
            </div>
          )}

          {sessionLoading && messages.length === 0 && (
            <p className="text-center text-gray-400 mt-20">Loading conversation…</p>
          )}

          {messages.map((msg, idx) => (
            <div
              key={idx}
              className={`flex ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}
            >
              <div
                className={`flex gap-3 max-w-[85%] ${
                  msg.role === 'user' ? 'flex-row-reverse' : ''
                }`}
              >
                <div
                  className={`w-8 h-8 rounded-full flex items-center justify-center flex-shrink-0 ${
                    msg.role === 'user'
                      ? 'bg-blue-500 text-white'
                      : msg.error || msg.system
                      ? 'bg-gray-100'
                      : 'bg-indigo-100'
                  }`}
                >
                  {msg.role === 'user' ? (
                    <User size={16} />
                  ) : (
                    <Bot
                      size={16}
                      className={msg.system ? 'text-gray-600' : 'text-indigo-700'}
                    />
                  )}
                </div>
                <div
                  className={`p-3 rounded-2xl text-sm ${
                    msg.role === 'user'
                      ? 'bg-blue-600 text-white rounded-br-md'
                      : msg.error
                      ? 'bg-red-50 text-red-800 border border-red-200'
                      : msg.system
                      ? 'bg-gray-100 text-gray-700 border border-gray-200'
                      : 'bg-white border border-gray-200 shadow-sm rounded-bl-md'
                  }`}
                >
                  {msg.role === 'assistant' && !msg.system ? (
                    <div className="prose prose-sm text-gray-800">
                      <ReactMarkdown
                        components={{
                          a: ({ href, children }) => (
                            <a
                              href={href}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="text-indigo-600 underline"
                            >
                              {children}
                            </a>
                          ),
                        }}
                      >
                        {autoLink(msg.content)}
                      </ReactMarkdown>
                    </div>
                  ) : (
                    <p className="whitespace-pre-wrap">{msg.content}</p>
                  )}
                  {msg.confidence && msg.role === 'assistant' && !msg.system && (
                    <div className="flex items-center gap-1 mt-2 text-xs text-gray-400">
                      <span className="inline-block w-2 h-2 rounded-full bg-green-400"></span>
                      Confidence: {Math.round(msg.confidence * 100)}%
                    </div>
                  )}
                </div>
              </div>
            </div>
          ))}

          {loading && (
            <div className="flex justify-start items-end gap-2">
              <div className="w-8 h-8 rounded-full bg-indigo-100 flex items-center justify-center">
                <Bot size={16} className="text-indigo-700" />
              </div>
              <div className="bg-white border border-gray-200 p-3 rounded-2xl rounded-bl-md shadow-sm flex items-center gap-2">
                {toolInUse === 'web_search' && <Search size={14} className="text-indigo-500" />}
                {toolInUse === 'calculator' && <Calculator size={14} className="text-indigo-500" />}
                <span className="text-sm text-gray-500">
                  {toolInUse === 'web_search'
                    ? 'Searching the web...'
                    : toolInUse === 'calculator'
                    ? 'Calculating...'
                    : 'Thinking...'}
                </span>
                <span className="typing-dot inline-block w-1.5 h-1.5 bg-gray-400 rounded-full"></span>
                <span className="typing-dot inline-block w-1.5 h-1.5 bg-gray-400 rounded-full"></span>
                <span className="typing-dot inline-block w-1.5 h-1.5 bg-gray-400 rounded-full"></span>
              </div>
            </div>
          )}
          <div ref={messagesEndRef} />
        </main>

        {/* Input Area */}
        <footer className="bg-white border-t border-gray-200 p-2 mx-4 mb-2 rounded-xl flex items-center shadow-sm">
          <input
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder={
              activeDocument
                ? `Ask about ${activeDocument.name}...`
                : 'Ask a research question...'
            }
            className="flex-1 px-3 py-2 bg-transparent outline-none text-sm"
            disabled={loading}
          />
          <button
            onClick={handleSend}
            disabled={loading || !input.trim()}
            className="bg-indigo-600 text-white p-2 rounded-lg hover:bg-indigo-700 disabled:opacity-50 transition"
            title="Send message"
          >
            <Send size={18} />
          </button>
        </footer>
      </div>
    </div>
  );
}