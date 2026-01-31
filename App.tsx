
import React, { useState, useEffect, useRef, useMemo } from 'react';
import { ChatMessage, ChatHistory, MessageRole, ConflictRecord } from './types';
import type { ActionItem } from './services/actions';
import { getMostRecentPending, markCompleted, touchFollowUp, createSmallFollowUp, loadActionItems } from './services/actions';
import { INITIAL_CONFLICTS } from './constants';
import { categorizeQuestion, findHistoricalContext } from './services/ragEngine';
import { callLumina, generateActionPlan } from './services/openaiService';
import { parseAdvice, formatAdvice } from './services/coachFormatter';

const MessageBubble: React.FC<{ msg: ChatMessage }> = ({ msg }) => {
  const isUser = msg.role === MessageRole.USER;
  return (
    <div className={`flex w-full mb-4 ${isUser ? 'justify-end' : 'justify-start'}`}>
      <div className={`max-w-[80%] rounded-2xl px-4 py-3 shadow-sm ${
        isUser 
          ? 'bg-indigo-600 text-white rounded-tr-none' 
          : 'bg-white text-slate-800 border border-slate-200 rounded-tl-none'
      }`}>
        <p className="text-sm leading-relaxed whitespace-pre-wrap">{msg.content}</p>
        <span className={`text-[10px] block mt-1 opacity-60 ${isUser ? 'text-right' : 'text-left'}`}>
          {new Date(msg.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
        </span>
      </div>
    </div>
  );
};

const App: React.FC = () => {
  const [activeTab, setActiveTab] = useState<'chat' | 'history'>('chat');
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState('');
  const [history, setHistory] = useState<ChatHistory[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [isGeneratingPlan, setIsGeneratingPlan] = useState(false);
  const [activeCategory, setActiveCategory] = useState<string | null>(null);
  const [showSaveModal, setShowSaveModal] = useState(false);
  const [streamingMode, setStreamingMode] = useState(true);
  const [followUpAction, setFollowUpAction] = useState<ActionItem | null>(null);
  const [followUpHandled, setFollowUpHandled] = useState(false);
  const [expectingObstacleForActionId, setExpectingObstacleForActionId] = useState<string | null>(null);
  const [followUpPhase, setFollowUpPhase] = useState<'idle' | 'askedInitial' | 'askedClarifier' | 'done'>('idle');
  const [followUpInitialAnswer, setFollowUpInitialAnswer] = useState<string | null>(null);
  const [followUpClarifierAnswer, setFollowUpClarifierAnswer] = useState<string | null>(null);
  const [pendingUserMessage, setPendingUserMessage] = useState<string | null>(null);
  const [awaitingClarification, setAwaitingClarification] = useState(false);
  
  // Filter States
  const [searchQuery, setSearchQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('All');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');

  const scrollRef = useRef<HTMLDivElement>(null);

  // Load from storage
  useEffect(() => {
    const saved = localStorage.getItem('lumina_history');
    if (saved) {
      const parsed = JSON.parse(saved);
      setHistory(parsed);
    }
    // Run follow-up check on mount
    try {
      const pending = getMostRecentPending();
      if (pending) {
        setFollowUpAction(pending);
        // Ask OpenAI to pose one concise clarifying question about the prior small action
        (async () => {
          try {
            const prompt = `Review this small action and ask one concise clarifying question only to help determine completion: "${pending.text}"`;
            const question = await callLumina(
              process.env.API_KEY || "",
              prompt,
              [],
              { category: 'Follow-up', advice: 'Follow-up check', historyContext: '', pendingPlan: undefined, useStreaming: false },
              { stream: false, clarifyOnly: true }
            );
            if (question) {
              setMessages(prev => [...prev, { role: MessageRole.ASSISTANT, content: question, timestamp: new Date().toISOString() }]);
              setFollowUpPhase('askedInitial');
            }
          } catch (e) {
            console.warn('Failed to get clarifying follow-up question', e);
            // Fallback to simple local prompt
            setMessages(prev => [...prev, { role: MessageRole.ASSISTANT, content: `Last time you planned: "${pending.text}". Did you complete it? (Yes/No/Partially)`, timestamp: new Date().toISOString() }]);
            setFollowUpPhase('askedInitial');
          }
        })();
      }
    } catch (e) {
      console.error('Follow-up check failed', e);
    }
  }, []);

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: 'smooth' });
  }, [messages, activeTab, isLoading]);

  const categories = useMemo(() => {
    const cats = new Set(history.map(h => h.category));
    return ['All', ...Array.from(cats)];
  }, [history]);

  const latestActionPlan = useMemo(() => {
    if (history.length === 0) return null;
    const sorted = [...history].sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
    return sorted[0].actionPlan;
  }, [history]);

  const filteredHistory = useMemo(() => {
    return history.filter(item => {
      const matchesSearch = item.title.toLowerCase().includes(searchQuery.toLowerCase());
      const matchesCategory = categoryFilter === 'All' || item.category === categoryFilter;
      
      const itemDate = new Date(item.date).setHours(0, 0, 0, 0);
      const start = startDate ? new Date(startDate).setHours(0, 0, 0, 0) : null;
      const end = endDate ? new Date(endDate).setHours(23, 59, 59, 999) : null;
      
      const matchesStart = !start || itemDate >= start;
      const matchesEnd = !end || itemDate <= end;

      return matchesSearch && matchesCategory && matchesStart && matchesEnd;
    });
  }, [history, searchQuery, categoryFilter, startDate, endDate]);

  const handleSend = async () => {
    if (!input.trim() || isLoading) return;
    // If we're expecting an obstacle answer for a follow-up, handle locally
    if (expectingObstacleForActionId) {
      const obstacle = input.trim();
      setInput('');
      setIsLoading(false);
      // Create a short ≤10min small step suggestion deterministically
      const smallText = `Small step (≤10 min): Try 5 minutes to ${obstacle}`;
      const original = loadActionItems().find(a => a.actionId === expectingObstacleForActionId) || undefined;
      const created = createSmallFollowUp(original as any || { actionId: '', text: obstacle, category: undefined, createdAt: new Date().toISOString(), status: 'pending' }, smallText);
      setMessages(prev => [...prev, {
        role: MessageRole.USER,
        content: obstacle,
        timestamp: new Date().toISOString()
      }, {
        role: MessageRole.ASSISTANT,
        content: `Thanks — here's a suggested tiny next step: ${smallText}`,
        timestamp: new Date().toISOString()
      }]);
      setExpectingObstacleForActionId(null);
      setFollowUpHandled(true);
      return;
    }

    const userMsg: ChatMessage = {
      role: MessageRole.USER,
      content: input,
      timestamp: new Date().toISOString()
    };

    setMessages(prev => [...prev, userMsg]);
    setInput('');
    setIsLoading(true);

    try {
      const category = categorizeQuestion(input, INITIAL_CONFLICTS);
      if (category) setActiveCategory(category.category);

      const historicalMatch = findHistoricalContext(input, history);
      let historicalSnippet = "";
      if (historicalMatch) {
        historicalSnippet = `In our previous chat on ${new Date(historicalMatch.chat.date).toLocaleDateString()}, we discussed: "${historicalMatch.chat.messages[0].content.substring(0, 50)}..."`;
      }

      // Handle pending small-action follow-up workflow first
      if (followUpAction && !followUpHandled) {
        // Phase: user answered the initial question posed by OpenAI about the prior small action
        if (followUpPhase === 'askedInitial') {
          const initial = input.trim();
          setFollowUpInitialAnswer(initial);
          try {
            const prompt = `Given the small action: "${followUpAction.text}" and the user's answer: "${initial}", ask exactly one concise clarifying question to help determine whether the action was completed. Do NOT provide a decision, only the single clarifying question.`;
            const clarQ = await callLumina(
              process.env.API_KEY || "",
              prompt,
              messages,
              { category: 'Follow-up', advice: 'Follow-up clarifier', historyContext: '', pendingPlan: undefined, useStreaming: false },
              { stream: false, clarifyOnly: true } as any
            );
            if (clarQ) {
              setMessages(prev => [...prev, { role: MessageRole.ASSISTANT, content: clarQ, timestamp: new Date().toISOString() }]);
              setFollowUpPhase('askedClarifier');
            }
          } catch (e) {
            console.warn('Failed to get clarifying question for follow-up', e);
            setMessages(prev => [...prev, { role: MessageRole.ASSISTANT, content: 'Could you clarify that a bit more?', timestamp: new Date().toISOString() }]);
            setFollowUpPhase('askedClarifier');
          } finally {
            setIsLoading(false);
          }
          return;
        }

        // Phase: user answered the clarifying question; now ask model to decide and update status
        if (followUpPhase === 'askedClarifier') {
          const clarifier = input.trim();
          setFollowUpClarifierAnswer(clarifier);
          try {
            const decisionPrompt = `Action: "${followUpAction.text}"\nUser initial answer: "${followUpInitialAnswer || ''}"\nClarifying answer: "${clarifier}"\nDecide whether the action should be marked \"completed\" or remain \"pending\". Respond with a JSON object exactly like {"status":"completed"|"pending","reason":"brief (1-2 sentences) explanation"} and nothing else.`;
            const decisionResp = await callLumina(
              process.env.API_KEY || "",
              decisionPrompt,
              messages,
              { category: 'Follow-up', advice: 'Decide completion', historyContext: '', pendingPlan: undefined, useStreaming: false }
            );

            // Try to extract JSON
            let parsedDecision: { status?: string; reason?: string } = {};
            try {
              parsedDecision = JSON.parse(decisionResp);
            } catch (e) {
              const m = decisionResp.match(/\{[\s\S]*\}/);
              if (m) {
                try { parsedDecision = JSON.parse(m[0]); } catch (_) { parsedDecision = {}; }
              }
            }

            const status = (parsedDecision.status || '').toLowerCase();
            const explanation = parsedDecision.reason || decisionResp;
            if (status === 'completed' || status === 'done' || status === 'yes') {
              markCompleted(followUpAction.actionId);
              setMessages(prev => [...prev, { role: MessageRole.ASSISTANT, content: `Marked as completed. ${explanation}`, timestamp: new Date().toISOString() }]);
            } else {
              touchFollowUp(followUpAction.actionId);
              setMessages(prev => [...prev, { role: MessageRole.ASSISTANT, content: `Kept open. ${explanation}`, timestamp: new Date().toISOString() }]);
            }
            setFollowUpHandled(true);
            setFollowUpPhase('done');
            setFollowUpAction(null);
          } catch (e) {
            console.error('Failed to decide follow-up status', e);
            setMessages(prev => [...prev, { role: MessageRole.ASSISTANT, content: "I couldn't determine the status — please mark it manually.", timestamp: new Date().toISOString() }]);
            setFollowUpHandled(true);
            setFollowUpAction(null);
          } finally {
            setIsLoading(false);
          }
          return;
        }
      }

      // If we're in the middle of a clarify cycle, this input is the user's answer to the clarifying question
      let aiResponse: string;
      if (awaitingClarification && pendingUserMessage) {
        const combined = `${pendingUserMessage}\nClarifying answer: ${input}`;
        aiResponse = await callLumina(
          process.env.API_KEY || "",
          combined,
          messages,
          {
            category: category?.category || "General Advice",
            advice: category?.advice_strategy || "Listen and ask clarifying questions.",
            historyContext: historicalSnippet,
            pendingPlan: messages.length === 0 ? latestActionPlan || undefined : undefined,
            useStreaming: streamingMode
          }
        );
        // reset clarify flow
        setPendingUserMessage(null);
        setAwaitingClarification(false);
      } else if (!awaitingClarification && !pendingUserMessage) {
        // Initial user message for a new topic: request exactly one clarifying question from the model
        const question = await callLumina(
          process.env.API_KEY || "",
          input,
          messages,
          {
            category: category?.category || "General Advice",
            advice: category?.advice_strategy || "Listen and ask clarifying questions.",
            historyContext: historicalSnippet,
            pendingPlan: messages.length === 0 ? latestActionPlan || undefined : undefined,
            useStreaming: false
          },
          { stream: false, clarifyOnly: true }
        );
        // Show the clarifying question to the user and wait for their answer
        setMessages(prev => [...prev, { role: MessageRole.ASSISTANT, content: question, timestamp: new Date().toISOString() }]);
        setPendingUserMessage(input);
        setAwaitingClarification(true);
        setIsLoading(false);
        return;
      } else {
        // Normal direct request (fallback)
        aiResponse = await callLumina(
          process.env.API_KEY || "",
          input,
          messages,
          {
            category: category?.category || "General Advice",
            advice: category?.advice_strategy || "Listen and ask clarifying questions.",
            historyContext: historicalSnippet,
            pendingPlan: messages.length === 0 ? latestActionPlan || undefined : undefined,
            useStreaming: streamingMode
          }
        );
      }

      let assistantContent = aiResponse;
      try {
        const parsed = parseAdvice(aiResponse);
        assistantContent = formatAdvice(parsed);
      } catch (e) {
        console.warn('Failed to parse advice, falling back to raw text', e);
        assistantContent = aiResponse;
      }

      const assistantMsg: ChatMessage = {
        role: MessageRole.ASSISTANT,
        content: assistantContent,
        timestamp: new Date().toISOString()
      };

      setMessages(prev => [...prev, assistantMsg]);
    } catch (err: any) {
      console.error(err);
      // Prefer showing OpenAI/API error details when available
      const apiMsg = err?.response?.data?.error?.message || err?.response?.data || err?.message || String(err);
      const content = apiMsg ? `Error from API: ${apiMsg}` : "I'm having a momentary connectivity lapse. Could you try rephrasing that?";
      setMessages(prev => [...prev, {
        role: MessageRole.ASSISTANT,
        content,
        timestamp: new Date().toISOString()
      }]);
    } finally {
      setIsLoading(false);
    }
  };

  const handleFollowUpResponse = (resp: 'yes' | 'no' | 'partially') => {
    if (!followUpAction) return;
    if (resp === 'yes') {
      markCompleted(followUpAction.actionId);
      setMessages(prev => [...prev, {
        role: MessageRole.ASSISTANT,
        content: `Thanks — I've marked "${followUpAction.text}" as completed.`,
        timestamp: new Date().toISOString()
      }]);
      setFollowUpHandled(true);
      setFollowUpAction(null);
    } else {
      touchFollowUp(followUpAction.actionId);
      setMessages(prev => [...prev, {
        role: MessageRole.ASSISTANT,
        content: 'Thanks for the update. What was the main obstacle? Please answer in one short sentence.',
        timestamp: new Date().toISOString()
      }]);
      setExpectingObstacleForActionId(followUpAction.actionId);
      setFollowUpHandled(true);
      setFollowUpAction(null);
    }
  };

  const saveToHistory = async () => {
    if (messages.length === 0) return;
    
    setIsGeneratingPlan(true);
    try {
      // 1. Generate the Action Plan via OpenAI
      const plan = await generateActionPlan(process.env.API_KEY || "", messages);

      const newSession: ChatHistory = {
        id: Date.now().toString(),
        title: messages[0].content.substring(0, 40) + "...",
        messages: [...messages],
        category: activeCategory || "General",
        date: new Date().toISOString(),
        actionPlan: plan
      };

      const updatedHistory = [newSession, ...history];
      setHistory(updatedHistory);
      localStorage.setItem('lumina_history', JSON.stringify(updatedHistory));
      setMessages([]);
      setActiveCategory(null);
      setShowSaveModal(false);
      setActiveTab('history');
    } catch (err) {
      console.error("Failed to save session with plan:", err);
    } finally {
      setIsGeneratingPlan(false);
    }
  };

  const loadSession = (session: ChatHistory) => {
    setMessages(session.messages);
    setActiveCategory(session.category);
    setActiveTab('chat');
  };

  return (
    <div className="flex h-screen overflow-hidden bg-slate-50">
      {/* Mobile Navigation Tab Bar */}
      <div className="lg:hidden fixed bottom-0 left-0 right-0 h-16 bg-white border-t border-slate-200 flex z-50 shadow-2xl">
        <button 
          onClick={() => setActiveTab('chat')}
          className={`flex-1 flex flex-col items-center justify-center gap-1 ${activeTab === 'chat' ? 'text-indigo-600' : 'text-slate-400'}`}
        >
          <i className="fas fa-comment-dots text-xl"></i>
          <span className="text-[10px] font-bold uppercase tracking-wider">Coach</span>
        </button>
        <button 
          onClick={() => setActiveTab('history')}
          className={`flex-1 flex flex-col items-center justify-center gap-1 ${activeTab === 'history' ? 'text-indigo-600' : 'text-slate-400'}`}
        >
          <i className="fas fa-history text-xl"></i>
          <span className="text-[10px] font-bold uppercase tracking-wider">History</span>
        </button>
      </div>

      {/* Main Content Area */}
      <div className={`flex-1 flex h-full ${activeTab === 'history' ? 'hidden lg:flex' : 'flex'}`}>
        {/* Left Frame: Chat Interface */}
        <main className="flex-1 flex flex-col bg-slate-50 relative border-r border-slate-200 h-full pb-16 lg:pb-0">
          <header className="px-6 py-4 bg-white border-b border-slate-200 flex items-center justify-between shadow-sm z-10">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 bg-indigo-600 rounded-xl flex items-center justify-center text-white shadow-lg shadow-indigo-200">
                <i className="fas fa-brain"></i>
              </div>
              <div className="hidden sm:block">
                <h1 className="font-bold text-slate-800 tracking-tight">Lumina AI</h1>
                <div className="flex items-center gap-1.5">
                  <span className="w-2 h-2 bg-green-500 rounded-full animate-pulse"></span>
                  <span className="text-[10px] font-medium text-slate-500 uppercase tracking-widest">Active Session</span>
                </div>
              </div>
            </div>
            
            <div className="flex gap-2">
              {messages.length > 0 && (
                <button 
                  onClick={() => setShowSaveModal(true)}
                  className="px-3 py-1.5 text-xs font-semibold text-indigo-600 hover:bg-indigo-50 border border-indigo-200 rounded-lg transition-all"
                >
                  <i className="fas fa-save mr-2"></i> Save & End
                </button>
              )}
              <button 
                onClick={() => { setMessages([]); setActiveCategory(null); }}
                className="px-3 py-1.5 text-xs font-semibold text-slate-500 hover:bg-slate-100 border border-slate-200 rounded-lg transition-all"
              >
                <i className="fas fa-plus mr-2"></i> New
              </button>
            </div>
          </header>

          <div 
            ref={scrollRef}
            className="flex-1 overflow-y-auto p-6 space-y-4"
          >
            {messages.length === 0 ? (
              <div className="h-full flex flex-col items-center justify-center text-center max-w-lg mx-auto">
                {followUpAction && !followUpHandled && (
                  <div className="w-full mb-6 bg-white border border-yellow-100 rounded-2xl p-6 shadow-sm text-left animate-in slide-in-from-top duration-300">
                    <div className="flex items-center gap-2 mb-3">
                      <div className="w-8 h-8 bg-yellow-50 rounded-lg flex items-center justify-center text-yellow-600">
                        <i className="fas fa-clock"></i>
                      </div>
                      <h3 className="text-sm font-bold text-slate-800 uppercase tracking-wider">Quick Follow-up</h3>
                    </div>
                    <p className="text-sm text-slate-700 mb-4">Last time you planned: <strong className="text-slate-900">{followUpAction?.text}</strong></p>
                    <div className="flex gap-2">
                      <button onClick={() => handleFollowUpResponse('yes')} className="px-3 py-2 bg-green-600 text-white rounded-xl">Yes</button>
                      <button onClick={() => handleFollowUpResponse('no')} className="px-3 py-2 bg-red-50 border border-red-200 text-red-700 rounded-xl">No</button>
                      <button onClick={() => handleFollowUpResponse('partially')} className="px-3 py-2 bg-amber-50 border border-amber-200 text-amber-700 rounded-xl">Partially</button>
                    </div>
                  </div>
                )}

                {latestActionPlan && latestActionPlan.length > 0 && (
                  <div className="w-full mb-8 bg-white border border-indigo-100 rounded-2xl p-6 shadow-sm text-left animate-in slide-in-from-top duration-500">
                    <div className="flex items-center gap-2 mb-4">
                      <div className="w-8 h-8 bg-indigo-50 rounded-lg flex items-center justify-center text-indigo-500">
                        <i className="fas fa-clipboard-check"></i>
                      </div>
                      <h3 className="text-sm font-bold text-slate-800 uppercase tracking-wider">Previous Action Plan</h3>
                    </div>
                    <ul className="space-y-3">
                      {latestActionPlan.map((action, i) => (
                        <li key={i} className="flex gap-3 text-sm text-slate-600">
                          <span className="text-indigo-400 font-bold">•</span>
                          {action}
                        </li>
                      ))}
                    </ul>
                    <div className="mt-6 pt-4 border-t border-slate-50">
                       <p className="text-xs text-indigo-500 font-medium italic">
                         "Lumina will ask you how these went as soon as you say hello."
                       </p>
                    </div>
                  </div>
                )}

                <div className="w-20 h-20 bg-indigo-50 rounded-full flex items-center justify-center text-indigo-500 mb-6 border border-indigo-100">
                  <i className="fas fa-comments text-3xl"></i>
                </div>
                {(() => {
                  const anySavedActions = loadActionItems().length > 0;
                  const hints = anySavedActions
                    ? ["I made progress on my plan!", "Something new came up today.", "I'm feeling stuck on my goals."]
                    : ["Work-Life Balance", "Productivity & Focus", "Interpersonal Conflict"];

                  return (
                    <>
                      <h2 className="text-xl font-bold text-slate-800 mb-2">{anySavedActions ? 'Ready for your next step?' : "Tell me what's on your mind today."}</h2>
                      <p className="text-slate-500 text-sm mb-8">
                        {anySavedActions
                          ? "I've remembered your last session. Tell me what's on your mind today, or let me know how your action plan progressed."
                          : "Choose a category below or type your question in the chatbox at the bottom"}
                      </p>
                      <div className="grid grid-cols-1 gap-2 w-full">
                        {hints.map((hint, i) => (
                          <button
                            key={i}
                            onClick={() => setInput(hint)}
                            className="text-left px-4 py-3 bg-white border border-slate-200 rounded-xl text-sm text-slate-600 hover:border-indigo-400 hover:bg-indigo-50 transition-all shadow-sm"
                          >
                            {hint}
                          </button>
                        ))}
                      </div>
                    </>
                  );
                })()}
              </div>
            ) : (
              messages.map((msg, i) => <MessageBubble key={i} msg={msg} />)
            )}
            {isLoading && (
              <div className="flex justify-start mb-4">
                <div className="bg-white border border-slate-200 rounded-2xl rounded-tl-none px-4 py-3 shadow-sm">
                  <div className="flex gap-1.5">
                    <span className="w-2 h-2 bg-slate-300 rounded-full animate-bounce" style={{ animationDelay: '0ms' }}></span>
                    <span className="w-2 h-2 bg-slate-300 rounded-full animate-bounce" style={{ animationDelay: '150ms' }}></span>
                    <span className="w-2 h-2 bg-slate-300 rounded-full animate-bounce" style={{ animationDelay: '300ms' }}></span>
                  </div>
                </div>
              </div>
            )}
          </div>

          {activeCategory && (
            <div className="mx-6 mb-4 px-4 py-2 bg-indigo-50 border border-indigo-100 rounded-lg flex items-center justify-between">
               <div className="flex items-center gap-2">
                  <i className="fas fa-tags text-indigo-400 text-xs"></i>
                  <span className="text-[10px] font-bold text-indigo-700 uppercase tracking-wider">Focus Area: {activeCategory}</span>
               </div>
               <button onClick={() => setActiveCategory(null)} className="text-indigo-400 hover:text-indigo-600"><i className="fas fa-times text-xs"></i></button>
            </div>
          )}

          <div className="p-6 pt-0">
            <div className="relative group">
              <textarea
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    handleSend();
                  }
                }}
                placeholder="Type your reflection here..."
                className="w-full bg-white border border-slate-200 rounded-2xl pl-5 pr-14 py-4 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 transition-all shadow-xl shadow-slate-200 resize-none max-h-40"
                rows={1}
              />
              <button 
                onClick={handleSend}
                disabled={!input.trim() || isLoading}
                className="absolute right-3 bottom-3 w-10 h-10 bg-indigo-600 hover:bg-indigo-700 disabled:bg-slate-300 text-white rounded-xl flex items-center justify-center transition-all shadow-md active:scale-95"
              >
                <i className="fas fa-paper-plane"></i>
              </button>
            </div>
          </div>
        </main>
      </div>

      {/* Right Frame: History Panel */}
      <aside className={`w-full lg:w-96 bg-white flex flex-col h-full border-l border-slate-200 transition-all z-20 ${activeTab === 'history' ? 'flex' : 'hidden lg:flex'}`}>
        <div className="p-6 border-b border-slate-200 space-y-4">
           <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <i className="fas fa-history text-indigo-500"></i>
                <h2 className="font-bold text-slate-800">History Explorer</h2>
              </div>
              <span className="text-[10px] bg-slate-100 px-2 py-0.5 rounded-full text-slate-500 font-bold uppercase">
                {filteredHistory.length} Matches
              </span>
           </div>

           {/* Filters */}
           <div className="space-y-3">
             <div className="relative">
               <i className="fas fa-search absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 text-xs"></i>
               <input 
                 type="text" 
                 placeholder="Search titles..." 
                 value={searchQuery}
                 onChange={(e) => setSearchQuery(e.target.value)}
                 className="w-full bg-slate-50 border border-slate-200 rounded-lg pl-9 pr-3 py-2 text-xs focus:ring-1 focus:ring-indigo-500 focus:outline-none"
               />
             </div>
             
             <div className="flex gap-2">
                <div className="flex-1">
                  <label className="text-[9px] font-bold text-slate-400 uppercase tracking-widest block mb-1">Category</label>
                  <select 
                    value={categoryFilter}
                    onChange={(e) => setCategoryFilter(e.target.value)}
                    className="w-full bg-slate-50 border border-slate-200 rounded-lg px-2 py-2 text-xs focus:outline-none"
                  >
                    {categories.map(cat => <option key={cat} value={cat}>{cat}</option>)}
                  </select>
                </div>
             </div>

             <div className="flex gap-2">
                <div className="flex-1">
                  <label className="text-[9px] font-bold text-slate-400 uppercase tracking-widest block mb-1">From</label>
                  <input 
                    type="date" 
                    value={startDate}
                    onChange={(e) => setStartDate(e.target.value)}
                    className="w-full bg-slate-50 border border-slate-200 rounded-lg px-2 py-1.5 text-xs focus:outline-none"
                  />
                </div>
                <div className="flex-1">
                  <label className="text-[9px] font-bold text-slate-400 uppercase tracking-widest block mb-1">To</label>
                  <input 
                    type="date" 
                    value={endDate}
                    onChange={(e) => setEndDate(e.target.value)}
                    className="w-full bg-slate-50 border border-slate-200 rounded-lg px-2 py-1.5 text-xs focus:outline-none"
                  />
                </div>
             </div>
           </div>
        </div>

        <div className="flex-1 overflow-y-auto p-4 space-y-3 pb-24 lg:pb-4">
          {filteredHistory.length === 0 ? (
            <div className="h-full flex flex-col items-center justify-center text-center opacity-40 py-12">
              <i className="fas fa-filter text-3xl mb-3"></i>
              <p className="text-xs font-medium">No sessions match filters</p>
            </div>
          ) : (
            filteredHistory.map((session) => (
              <div 
                key={session.id}
                onClick={() => loadSession(session)}
                className="group p-4 bg-slate-50 hover:bg-white border border-slate-100 hover:border-indigo-200 rounded-xl cursor-pointer transition-all hover:shadow-md"
              >
                <div className="flex items-center justify-between mb-2">
                  <span className="text-[10px] font-bold text-indigo-600 uppercase tracking-tighter bg-indigo-50 px-2 py-0.5 rounded">
                    {session.category}
                  </span>
                  <span className="text-[10px] text-slate-400">
                    {new Date(session.date).toLocaleDateString()}
                  </span>
                </div>
                <h4 className="text-xs font-semibold text-slate-800 line-clamp-2 leading-relaxed mb-1">
                  {session.title}
                </h4>
                
                {session.actionPlan && session.actionPlan.length > 0 && (
                  <div className="mb-3">
                    <div className="flex items-center gap-1 text-[9px] text-indigo-500 font-bold uppercase mb-1">
                      <i className="fas fa-list-check"></i>
                      Action Plan Formed
                    </div>
                  </div>
                )}

                <div className="flex items-center justify-between text-[10px]">
                  <div className="flex items-center gap-1.5 text-slate-500">
                    <i className="fas fa-comment-dots"></i>
                    <span>{session.messages.length} messages</span>
                  </div>
                  <i className="fas fa-chevron-right text-indigo-300 opacity-0 group-hover:opacity-100 transition-opacity"></i>
                </div>
              </div>
            ))
          )}
        </div>

        <div className="p-4 bg-slate-50 border-t border-slate-200 hidden lg:block">
          <div className="p-3 bg-white border border-slate-200 rounded-xl">
             <div className="flex items-center gap-2 mb-2">
               <div className="w-2 h-2 bg-indigo-500 rounded-full"></div>
               <span className="text-[10px] font-bold text-slate-800 uppercase tracking-wider">Context Logic</span>
             </div>
             <p className="text-[9px] text-slate-500 leading-tight">
               Lumina identifies your last action plan and prioritizes checking on it during the next session to ensure continuity.
             </p>
          </div>
        </div>
      </aside>

      {/* Save Modal */}
      {showSaveModal && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-900/40 backdrop-blur-sm px-4">
          <div className="bg-white rounded-2xl p-8 max-w-sm w-full shadow-2xl border border-slate-200 animate-in fade-in zoom-in duration-200">
            <div className="w-12 h-12 bg-indigo-50 rounded-full flex items-center justify-center text-indigo-600 mb-6">
              <i className="fas fa-sparkles text-xl"></i>
            </div>
            <h3 className="text-xl font-bold text-slate-800 mb-2">Form Action Plan?</h3>
            <p className="text-slate-500 text-sm mb-6">
              Saving will end the session. Lumina will analyze our chat to create a concrete list of next steps for you.
            </p>
            
            <div className="flex flex-col gap-3">
              <button 
                onClick={saveToHistory}
                disabled={isGeneratingPlan}
                className="w-full px-4 py-3 bg-indigo-600 text-white font-semibold rounded-xl hover:bg-indigo-700 shadow-lg shadow-indigo-200 transition-all flex items-center justify-center gap-3 disabled:opacity-70"
              >
                {isGeneratingPlan ? (
                  <>
                    <i className="fas fa-circle-notch animate-spin"></i>
                    Analyzing Session...
                  </>
                ) : (
                  <>
                    <i className="fas fa-check"></i>
                    Generate & Save Session
                  </>
                )}
              </button>
              <button 
                onClick={() => {
                  // Start a new coaching session: close modal and reset UI to initial state
                  setShowSaveModal(false);
                  setMessages([]);
                  setActiveCategory(null);
                  setFollowUpAction(null);
                  setFollowUpHandled(true);
                  setFollowUpPhase('idle');
                  setFollowUpInitialAnswer(null);
                  setFollowUpClarifierAnswer(null);
                  setPendingUserMessage(null);
                  setAwaitingClarification(false);
                }}
                disabled={isGeneratingPlan}
                className="w-full px-4 py-3 bg-slate-100 text-slate-600 font-semibold rounded-xl hover:bg-slate-200 transition-all"
              >
                Start a New Coaching Session
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default App;
