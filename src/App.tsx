/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect } from 'react';
import { 
  Instagram, 
  Facebook, 
  Plus, 
  Send, 
  LayoutDashboard, 
  UserCircle, 
  LogOut, 
  Image as ImageIcon, 
  Video, 
  Layers,
  CheckCircle2,
  AlertCircle,
  ExternalLink,
  Loader2,
  Trash2,
  Settings,
  Calendar as CalendarIcon,
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  Check,
  Upload,
  LayoutGrid,
  X,
  BarChart3,
  PenTool
} from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { storage } from './lib/firebase';
import { setStoredToken, clearStoredToken } from './lib/authFetch';
import { cn } from './lib/utils';
import { InstagramAccount, PostData, User } from './types';
import Analytics from './components/Analytics';
import Management from './components/Management';

export default function App() {
  const [user, setUser] = useState<User | null>(null);
  const [activeTab, setActiveTab] = useState<'dashboard' | 'accounts' | 'post' | 'calendar' | 'settings' | 'analytics' | 'management'>('dashboard');
  const [accounts, setAccounts] = useState<InstagramAccount[]>([]);
  const [loginEmail, setLoginEmail] = useState('');
  const [loginPassword, setLoginPassword] = useState('');
  const [loginError, setLoginError] = useState('');
  const [isLoggingIn, setIsLoggingIn] = useState(false);
  const [logoUrl, setLogoUrl] = useState('https://i.postimg.cc/x8hgW4G5/Logo-Bonsono-1.png');

  // Post State
  const [selectedAccountIds, setSelectedAccountIds] = useState<string[]>([]);
  const [postCaption, setPostCaption] = useState('');
  const [postMediaUrl, setPostMediaUrl] = useState('');
  const [postCoverUrl, setPostCoverUrl] = useState('');
  const [postType, setPostType] = useState<PostData['mediaType']>('IMAGE');
  const [carouselUrls, setCarouselUrls] = useState<string[]>([]);
  const [uploadProgress, setUploadProgress] = useState<number>(0);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [mediaExpiryDate, setMediaExpiryDate] = useState<string>('');

  // Synchronize postMediaUrl with carouselUrls[0] when in CAROUSEL or multiple STORY mode
  useEffect(() => {
    if ((postType === 'CAROUSEL' || postType === 'STORY') && carouselUrls.length > 0) {
      setPostMediaUrl(carouselUrls[0]);
    } else if (postType === 'CAROUSEL' && carouselUrls.length === 0) {
      setPostMediaUrl('');
    }
  }, [carouselUrls, postType]);
  const [isUploading, setIsUploading] = useState(false);
  const [isUploadingCover, setIsUploadingCover] = useState(false);
  const [isUploadingCarousel, setIsUploadingCarousel] = useState(false);
  const [shareToFb, setShareToFb] = useState(true);
  const [isPosting, setIsPosting] = useState(false);
  const [postStatus, setPostStatus] = useState<{ id: string; status: 'idle' | 'loading' | 'success' | 'error'; message?: string }[]>([]);
  
  // Scheduling State
  const [isScheduling, setIsScheduling] = useState(false);
  const [scheduledAt, setScheduledAt] = useState('');
  const [scheduledPosts, setScheduledPosts] = useState<any[]>([]);
  
  // Calendar State
  const [currentDate, setCurrentDate] = useState(new Date());

  // Account Management State
  const [newAccessToken, setNewAccessToken] = useState('');
  const [isAddingAccount, setIsAddingAccount] = useState(false);
  const [addAccountError, setAddAccountError] = useState('');
  const [tokenStatus, setTokenStatus] = useState<Record<string, { valid: boolean; loading: boolean; error?: string }>>({});
  const [isAccountDropdownOpen, setIsAccountDropdownOpen] = useState(false);

  // External Link Auto-Ingest State
  const [isIngestingLink, setIsIngestingLink] = useState(false);
  const [ingestStatus, setIngestStatus] = useState('');

  const handleIngestUrl = async (urlToProcess: string, target: 'post' | 'carousel' = 'post') => {
    if (!urlToProcess || !urlToProcess.trim()) return;
    setIsIngestingLink(true);
    setIngestStatus('Otimizando vídeo e baixando para o servidor seguro...');
    try {
      const resp = await fetch('/api/ingest-url', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: urlToProcess.trim() })
      });
      const data = await resp.json();
      if (resp.ok && data.url) {
        if (target === 'post') {
          setPostMediaUrl(data.url);
        } else {
          setCarouselUrls(prev => [...prev, data.url]);
        }
        setIngestStatus('Link convertido e otimizado com sucesso para o Instagram! ✅');
      } else {
        setIngestStatus(`Aviso: ${data.error || 'Não foi possível otimizar o link automaticamente.'}`);
      }
    } catch (e: any) {
      setIngestStatus('Erro de conexão ao tentar otimizar o link.');
    } finally {
      setIsIngestingLink(false);
    }
  };

  useEffect(() => {
    document.title = 'Labs Bonsono';

    const savedUser = localStorage.getItem('bonsono_user');
    const savedToken = localStorage.getItem('bonsono_admin_token');
    if (savedUser && savedToken) setUser(JSON.parse(savedUser));

    const savedAccounts = localStorage.getItem('bonsono_accounts');
    if (savedAccounts) {
      const parsedAccounts = JSON.parse(savedAccounts);
      setAccounts(parsedAccounts);
      verifyAllTokens(parsedAccounts);
    }
    
    fetchScheduledPosts();
  }, []);

  const readApiJson = async (response: Response) => {
    const contentType = response.headers.get('content-type') || '';
    if (!contentType.includes('application/json')) {
      const bodyStart = (await response.text()).slice(0, 120).trim();
      if (response.status === 404) {
        throw new Error('API nao encontrada na VPS. Confirme se o EasyPanel esta rodando o servidor Node com "npm start" ou o Dockerfile, e nao apenas hospedagem estatica.');
      }
      throw new Error(`Resposta invalida da API (${response.status}). Inicio da resposta: ${bodyStart || 'vazio'}`);
    }
    return response.json();
  };

  const verifyAllTokens = async (accountsToVerify: InstagramAccount[]) => {
    const uniqueTokens = Array.from(new Set(accountsToVerify.map(a => a.accessToken)));
    
    for (const token of uniqueTokens) {
      setTokenStatus(prev => ({ ...prev, [token]: { valid: false, loading: true } }));
      try {
        const response = await fetch('/api/verify-token', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ accessToken: token })
        });
        const data = await readApiJson(response);
        setTokenStatus(prev => ({ 
          ...prev, 
          [token]: { valid: data.valid, loading: false, error: data.error } 
        }));
      } catch (error) {
        setTokenStatus(prev => ({ 
          ...prev, 
          [token]: { valid: false, loading: false, error: 'Erro de conexão' } 
        }));
      }
    }
  };

  useEffect(() => {
    if (activeTab === 'calendar' || activeTab === 'dashboard') {
      fetchScheduledPosts();
    }
  }, [activeTab]);

  const fetchScheduledPosts = async () => {
    try {
      const response = await fetch('/api/scheduled');
      const data = await response.json();
      setScheduledPosts(data);
    } catch (error) {
      console.error('Error fetching scheduled posts:', error);
    }
  };

  const deleteScheduledPost = async (id: string) => {
    try {
      await fetch(`/api/scheduled/${id}`, { method: 'DELETE' });
      fetchScheduledPosts();
    } catch (error) {
      console.error('Error deleting scheduled post:', error);
    }
  };

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoginError('');
    setIsLoggingIn(true);
    try {
      const response = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: loginEmail, password: loginPassword })
      });
      const data = await response.json();

      if (response.ok && data.token) {
        setStoredToken(data.token);
        const newUser = { email: loginEmail, isAuthenticated: true };
        setUser(newUser);
        localStorage.setItem('bonsono_user', JSON.stringify(newUser));
        setLoginError('');
      } else {
        setLoginError(data.error || 'Credenciais inválidas. Tente novamente.');
      }
    } catch (error) {
      setLoginError('Erro de conexão ao tentar fazer login. Tente novamente.');
    } finally {
      setIsLoggingIn(false);
    }
  };

  const handleLogout = () => {
    setUser(null);
    localStorage.removeItem('bonsono_user');
    clearStoredToken();
  };

  const addAccount = async () => {
    if (!newAccessToken) return;
    setIsAddingAccount(true);
    setAddAccountError('');

    try {
      const response = await fetch('/api/accounts/validate', {
        method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ accessToken: newAccessToken })
      });
      
      const data = await readApiJson(response);
      
      if (!response.ok) {
        throw new Error(data.error || 'Erro ao validar token');
      }

      // Filter out accounts already added
      const newAccounts = data.accounts.filter((newAcc: InstagramAccount) => 
        !accounts.some(existingAcc => existingAcc.instagramBusinessId === newAcc.instagramBusinessId)
      );

      if (newAccounts.length === 0) {
        setAddAccountError('Todas as contas encontradas já foram adicionadas.');
      } else {
        const updatedAccounts = [...accounts, ...newAccounts];
        setAccounts(updatedAccounts);
        localStorage.setItem('bonsono_accounts', JSON.stringify(updatedAccounts));
        setNewAccessToken('');
      }
      setIsAddingAccount(false);
    } catch (error: any) {
      setAddAccountError(error.message || 'Erro ao validar token. Verifique se o token é válido e tem as permissões necessárias.');
      setIsAddingAccount(false);
    }
  };

  const removeAccount = (id: string) => {
    const updatedAccounts = accounts.filter(acc => acc.id !== id);
    setAccounts(updatedAccounts);
    localStorage.setItem('bonsono_accounts', JSON.stringify(updatedAccounts));
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>, target: 'post' | 'logo' | 'cover' | 'carousel') => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (target === 'cover') setIsUploadingCover(true);
    else if (target === 'carousel') setIsUploadingCarousel(true);
    else setIsUploading(true);
    
    setUploadProgress(0);
    setUploadError(null);
    
    try {
      const formData = new FormData();
      formData.append('file', file);
      if (target === 'logo') {
        // The logo is a persistent brand asset, not disposable post media —
        // it should never be auto-deleted.
        formData.append('permanent', 'true');
      } else if (mediaExpiryDate) {
        formData.append('expiresAt', mediaExpiryDate);
      }

      const xhr = new XMLHttpRequest();
      
      // Track progress
      xhr.upload.addEventListener('progress', (event) => {
        if (event.lengthComputable) {
          const progress = Math.round((event.loaded / event.total) * 100);
          setUploadProgress(progress);
        }
      });

      // Handle response
      xhr.onload = () => {
        if (xhr.status >= 200 && xhr.status < 300) {
          try {
            const response = JSON.parse(xhr.responseText);
            const url = response.url;

            if (target === 'post') {
              setPostMediaUrl(url);
            } else if (target === 'cover') {
              setPostCoverUrl(url);
            } else if (target === 'carousel') {
              setCarouselUrls(prev => [...prev, url]);
            } else {
              setLogoUrl(url);
            }
          } catch (e) {
            setUploadError('Erro ao processar resposta do servidor.');
          } finally {
            setIsUploading(false);
            setIsUploadingCover(false);
            setIsUploadingCarousel(false);
            setUploadProgress(0);
          }
        } else {
          try {
            const errorData = JSON.parse(xhr.responseText);
            let errMsg = errorData.error || `Erro ${xhr.status}`;
            if (errorData.details) errMsg += ` (${errorData.details})`;
            if (errorData.bucket) errMsg += ` [Bucket: ${errorData.bucket}]`;
            if (errorData.tried && Array.isArray(errorData.tried)) {
              errMsg += ` | Tentativas: ${errorData.tried.join(', ')}`;
            }
            setUploadError(errMsg);
          } catch (e) {
            setUploadError(`Erro ${xhr.status}: O arquivo pode ser muito grande ou o servidor está instável.`);
          }
          setIsUploading(false);
          setIsUploadingCover(false);
          setIsUploadingCarousel(false);
        }
      };

      xhr.onerror = () => {
        setUploadError('Erro de rede ou permissão ao tentar subir o arquivo para o servidor local.');
        setIsUploading(false);
        setIsUploadingCover(false);
        setIsUploadingCarousel(false);
      };

      xhr.open('POST', '/api/upload', true);
      xhr.send(formData);
    } catch (error: any) {
      console.error('Upload catch error:', error);
      alert('Erro inesperado: ' + error.message);
      setIsUploading(false);
      setIsUploadingCover(false);
      setIsUploadingCarousel(false);
    }
  };

  const handlePost = async () => {
    if (selectedAccountIds.length === 0) {
      alert('Selecione pelo menos uma conta para postar.');
      return;
    }
    if (postType === 'CAROUSEL') {
      if (carouselUrls.length < 2) {
        alert('Um carrossel precisa de pelo menos 2 mídias.');
        return;
      }
    } else if (postType === 'STORY') {
      if (!postMediaUrl && carouselUrls.length === 0) {
        alert('Insira pelo menos uma mídia para o Story.');
        return;
      }
    } else {
      if (!postMediaUrl) {
        alert('Insira a URL da imagem ou vídeo.');
        return;
      }
    }
    if (isScheduling && !scheduledAt) {
      alert('Selecione uma data e hora para o agendamento.');
      return;
    }

    setIsPosting(true);
    const initialStatus = selectedAccountIds.map(id => ({ id, status: 'loading' as const }));
    setPostStatus(initialStatus);

    // Post to each account
    let allSuccessful = true;
    for (const accountId of selectedAccountIds) {
      const account = accounts.find(a => a.id === accountId);
      if (!account) continue;

      // 15-30 seconds delay between accounts to avoid hitting Instagram rate limits
      // Videos need more time to allow IG's processing of the same URL across accounts
      if (selectedAccountIds.indexOf(accountId) > 0) {
        const isVideoContext = postType === 'VIDEO' || postType === 'REELS' || postType === 'STORY';
        const waitTime = isVideoContext ? 30000 : 15000;
        await new Promise(resolve => setTimeout(resolve, waitTime));
      }

      // Basic URL validation
      const urlToValidate = postType === 'CAROUSEL' ? carouselUrls[0] : postMediaUrl;
      const isDirectLink = /\.(jpg|jpeg|png|webp|mp4|mov|avi|wmv)($|\?)/i.test(urlToValidate || '') || 
                          urlToValidate?.includes('dropbox.com') || 
                          urlToValidate?.includes('drive.google.com') ||
                          urlToValidate?.includes('firebasestorage.googleapis.com'); // Added Firebase Storage
      const isThumbnail = /gstatic\.com|googleusercontent\.com|encrypted-tbn/i.test(urlToValidate || '');
      
      if (isThumbnail) {
        alert('Atenção: Você está tentando usar um link de miniatura (thumbnail). Esses links geralmente não funcionam no Instagram.');
      }

      try {
        const response = await fetch('/api/post', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            account,
            postData: {
              caption: postType === 'STORY' ? '' : postCaption,
              mediaUrl: postMediaUrl,
              coverUrl: postCoverUrl,
              carouselUrls: carouselUrls.length > 0 ? carouselUrls : undefined,
              mediaType: postType,
              shareToFacebook: shareToFb,
              scheduledAt: isScheduling ? new Date(scheduledAt).toISOString() : undefined
            }
          })
        });

        const data = await response.json();
        if (!response.ok) throw new Error(data.error || 'Erro desconhecido na API');

        setPostStatus(prev => prev.map(s => s.id === accountId ? { ...s, status: 'success' } : s));
      } catch (error: any) {
        console.error(`Error posting to ${account.username}:`, error);
        setPostStatus(prev => prev.map(s => s.id === accountId ? { ...s, status: 'error', message: error.message } : s));
        allSuccessful = false;
      }
    }

    // Post published
    setIsPosting(false);
    if (isScheduling) {
      fetchScheduledPosts();
      alert('Postagens agendadas com sucesso!');
    }
  };

  // Calendar Helpers
  const getDaysInMonth = (date: Date) => {
    const year = date.getFullYear();
    const month = date.getMonth();
    const firstDay = new Date(year, month, 1).getDay();
    const daysInMonth = new Date(year, month + 1, 0).getDate();
    
    const days = [];
    for (let i = 0; i < firstDay; i++) days.push(null);
    for (let i = 1; i <= daysInMonth; i++) days.push(new Date(year, month, i));
    
    return days;
  };

  const monthNames = ["Janeiro", "Fevereiro", "Março", "Abril", "Maio", "Junho", "Julho", "Agosto", "Setembro", "Outubro", "Novembro", "Dezembro"];

  if (!user) {
    return (
      <div className="min-h-screen bg-[#F8F9FA] flex items-center justify-center p-4 font-sans">
        <motion.div 
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          className="max-w-md w-full bg-white rounded-[2rem] shadow-2xl border border-gray-100 overflow-hidden"
        >
          <div className="p-10">
            <div className="flex justify-center mb-10">
              <img 
                src={logoUrl} 
                alt="Bonsono Colchões" 
                className="h-16 w-auto object-contain brightness-0"
                referrerPolicy="no-referrer"
              />
            </div>
            <p className="text-gray-400 text-center mb-10 text-sm">Gerencie suas redes sociais com facilidade.</p>
            
            <form onSubmit={handleLogin} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-gray-400 uppercase tracking-wider mb-1">E-mail</label>
                <input 
                  type="email" 
                  value={loginEmail || ''}
                  onChange={(e) => setLoginEmail(e.target.value)}
                  className="w-full px-4 py-3 rounded-xl border border-gray-100 bg-gray-50 focus:bg-white focus:outline-none focus:ring-2 focus:ring-black/5 transition-all"
                  placeholder="marketing@bonsonocolchoes.com.br"
                  required
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-gray-400 uppercase tracking-wider mb-1">Senha</label>
                <input 
                  type="password" 
                  value={loginPassword || ''}
                  onChange={(e) => setLoginPassword(e.target.value)}
                  className="w-full px-4 py-3 rounded-xl border border-gray-100 bg-gray-50 focus:bg-white focus:outline-none focus:ring-2 focus:ring-black/5 transition-all"
                  placeholder="••••••••"
                  required
                />
              </div>
              {loginError && (
                <div className="p-3 bg-red-50 text-red-600 text-sm rounded-xl flex items-center gap-2">
                  <AlertCircle size={16} />
                  {loginError}
                </div>
              )}
              <button 
                type="submit"
                disabled={isLoggingIn}
                className="w-full py-4 bg-[#001B3D] text-white rounded-xl font-semibold hover:bg-[#002B5B] transition-colors shadow-lg shadow-blue-900/20 disabled:opacity-60 disabled:cursor-not-allowed flex items-center justify-center gap-2"
              >
                {isLoggingIn ? (
                  <>
                    <Loader2 className="animate-spin" size={18} />
                    Entrando...
                  </>
                ) : 'Entrar'}
              </button>
            </form>
          </div>
          <div className="bg-gray-50 p-4 text-center border-t border-gray-100">
            <p className="text-xs text-gray-400">© 2026 Bonsono Colchões. Todos os direitos reservados.</p>
          </div>
        </motion.div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#F8F9FA] flex font-sans">
      {/* Sidebar */}
      <aside className="w-64 bg-[#001B3D] flex flex-col text-white shadow-xl">
        <div className="p-8">
          <img 
            src={logoUrl} 
            alt="Bonsono Colchões" 
            className="h-12 w-auto object-contain"
            referrerPolicy="no-referrer"
          />
        </div>

        <nav className="flex-1 px-4 py-4 space-y-1">
          <button 
            onClick={() => setActiveTab('dashboard')}
            className={cn(
              "w-full flex items-center gap-3 px-4 py-3 rounded-xl text-sm font-medium transition-all",
              activeTab === 'dashboard' ? "bg-white/10 text-white shadow-lg" : "text-white/60 hover:bg-white/5 hover:text-white"
            )}
          >
            <LayoutDashboard size={18} />
            Dashboard
          </button>
          <button 
            onClick={() => setActiveTab('post')}
            className={cn(
              "w-full flex items-center gap-3 px-4 py-3 rounded-xl text-sm font-medium transition-all",
              activeTab === 'post' ? "bg-white/10 text-white shadow-lg" : "text-white/60 hover:bg-white/5 hover:text-white"
            )}
          >
            <Send size={18} />
            Publicar
          </button>
          <button 
            onClick={() => setActiveTab('calendar')}
            className={cn(
              "w-full flex items-center gap-3 px-4 py-3 rounded-xl text-sm font-medium transition-all",
              activeTab === 'calendar' ? "bg-white/10 text-white shadow-lg" : "text-white/60 hover:bg-white/5 hover:text-white"
            )}
          >
            <CalendarIcon size={18} />
            Agendamento
          </button>
          <button 
            onClick={() => setActiveTab('analytics')}
            className={cn(
              "w-full flex items-center gap-3 px-4 py-3 rounded-xl text-sm font-medium transition-all",
              activeTab === 'analytics' ? "bg-white/10 text-white shadow-lg" : "text-white/60 hover:bg-white/5 hover:text-white"
            )}
          >
            <BarChart3 size={18} />
            Relatórios
          </button>
          <button 
            onClick={() => setActiveTab('management')}
            className={cn(
              "w-full flex items-center gap-3 px-4 py-3 rounded-xl text-sm font-medium transition-all",
              activeTab === 'management' ? "bg-white/10 text-white shadow-lg" : "text-white/60 hover:bg-white/5 hover:text-white"
            )}
          >
            <Instagram size={18} />
            Gerenciar Perfis
          </button>
          <button 
            onClick={() => setActiveTab('accounts')}
            className={cn(
              "w-full flex items-center gap-3 px-4 py-3 rounded-xl text-sm font-medium transition-all",
              activeTab === 'accounts' ? "bg-white/10 text-white shadow-lg" : "text-white/60 hover:bg-white/5 hover:text-white"
            )}
          >
            <UserCircle size={18} />
            Contas
          </button>
          <button 
            onClick={() => setActiveTab('settings')}
            className={cn(
              "w-full flex items-center gap-3 px-4 py-3 rounded-xl text-sm font-medium transition-all",
              activeTab === 'settings' ? "bg-white/10 text-white shadow-lg" : "text-white/60 hover:bg-white/5 hover:text-white"
            )}
          >
            <Settings size={18} />
            Configurações
          </button>
        </nav>

        <div className="p-4 border-t border-white/5">
          <div className="flex items-center gap-3 px-4 py-3 mb-2 bg-white/5 rounded-2xl">
            <div className="w-8 h-8 bg-white/10 rounded-full flex items-center justify-center text-white/80">
              <UserCircle size={20} />
            </div>
            <div className="flex-1 overflow-hidden">
              <p className="text-xs font-semibold text-white truncate">Marketing Bonsono</p>
              <p className="text-[10px] text-white/40 truncate">{user.email}</p>
            </div>
          </div>
          <button 
            onClick={handleLogout}
            className="w-full flex items-center gap-3 px-4 py-3 rounded-xl text-sm font-medium text-red-400 hover:bg-red-400/10 transition-all"
          >
            <LogOut size={18} />
            Sair
          </button>
        </div>
      </aside>

      {/* Main Content */}
      <main className="flex-1 overflow-y-auto p-8">
        <AnimatePresence mode="wait">
          {activeTab === 'dashboard' && (
            <motion.div 
              key="dashboard"
              initial={{ opacity: 0, x: 20 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: -20 }}
              className="max-w-5xl mx-auto"
            >
              <header className="mb-8">
                <h2 className="text-3xl font-bold text-[#001B3D]">Dashboard</h2>
                <p className="text-gray-500">Visão geral das suas contas e atividades.</p>
              </header>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-6 mb-8">
                <div className="bg-white p-6 rounded-3xl border border-gray-100 shadow-sm">
                  <p className="text-xs font-semibold text-gray-400 uppercase tracking-wider mb-2">Contas Conectadas</p>
                  <p className="text-4xl font-light text-gray-900">{accounts.length}</p>
                </div>
                <div className="bg-white p-6 rounded-3xl border border-gray-100 shadow-sm">
                  <p className="text-xs font-semibold text-gray-400 uppercase tracking-wider mb-2">Agendados</p>
                  <p className="text-4xl font-light text-gray-900">{scheduledPosts.filter(p => p.status === 'pending').length}</p>
                </div>
                <div className="bg-white p-6 rounded-3xl border border-gray-100 shadow-sm">
                  <p className="text-xs font-semibold text-gray-400 uppercase tracking-wider mb-2">Engajamento Médio</p>
                  <p className="text-4xl font-light text-gray-900">4.2%</p>
                </div>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-8">
                <div className="bg-white rounded-3xl border border-gray-100 shadow-sm overflow-hidden">
                  <div className="p-6 border-b border-gray-50 flex justify-between items-center">
                    <h3 className="font-semibold text-gray-900">Contas Ativas</h3>
                    <button 
                      onClick={() => setActiveTab('accounts')}
                      className="text-xs font-semibold text-black hover:underline"
                    >
                      Gerenciar
                    </button>
                  </div>
                  <div className="divide-y divide-gray-50">
                    {accounts.length === 0 ? (
                      <div className="p-12 text-center">
                        <p className="text-gray-400 text-sm">Nenhuma conta conectada ainda.</p>
                      </div>
                    ) : (
                      accounts.map(acc => (
                        <div key={acc.id} className="p-4 flex items-center justify-between hover:bg-gray-50 transition-colors">
                          <div className="flex items-center gap-4">
                            <img 
                              src={acc.profilePictureUrl} 
                              alt={acc.username} 
                              className="w-10 h-10 rounded-full bg-gray-100"
                              referrerPolicy="no-referrer"
                            />
                            <div>
                              <p className="text-sm font-semibold text-gray-900">@{acc.username}</p>
                              <p className="text-xs text-gray-400">{acc.name}</p>
                            </div>
                          </div>
                          <div className="flex items-center gap-2">
                            <span className="px-2 py-1 bg-green-50 text-green-600 text-[10px] font-bold rounded-full uppercase">Ativo</span>
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                </div>

                <div className="bg-white rounded-3xl border border-gray-100 shadow-sm overflow-hidden">
                  <div className="p-6 border-b border-gray-50 flex justify-between items-center">
                    <h3 className="font-semibold text-gray-900">Próximos Agendamentos</h3>
                    <button 
                      onClick={fetchScheduledPosts}
                      className="text-xs font-semibold text-black hover:underline"
                    >
                      Atualizar
                    </button>
                  </div>
                  <div className="divide-y divide-gray-50 max-h-[400px] overflow-y-auto">
                    {scheduledPosts.length === 0 ? (
                      <div className="p-12 text-center">
                        <p className="text-gray-400 text-sm">Nenhum post agendado.</p>
                      </div>
                    ) : (
                      scheduledPosts.map(post => (
                        <div key={post.id} className="p-4 flex items-center justify-between hover:bg-gray-50 transition-colors">
                          <div className="flex items-center gap-3 overflow-hidden">
                            <img 
                              src={post.postData.mediaUrl} 
                              className="w-10 h-10 rounded-lg object-cover bg-gray-100 flex-shrink-0"
                              referrerPolicy="no-referrer"
                            />
                            <div className="overflow-hidden">
                              <p className="text-xs font-semibold text-gray-900 truncate">@{post.account.username}</p>
                              <p className="text-[10px] text-gray-400">
                                {new Date(post.scheduled_at).toLocaleString('pt-BR')}
                              </p>
                              <span className={cn(
                                "text-[8px] font-bold uppercase px-1.5 py-0.5 rounded-full mt-1 inline-block",
                                post.status === 'pending' ? "bg-yellow-50 text-yellow-600" :
                                post.status === 'success' ? "bg-green-50 text-green-600" : "bg-red-50 text-red-600"
                              )}>
                                {post.status}
                              </span>
                            </div>
                          </div>
                          <button 
                            onClick={() => deleteScheduledPost(post.id)}
                            className="p-2 text-gray-300 hover:text-red-500 rounded-lg"
                          >
                            <Trash2 size={14} />
                          </button>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              </div>
            </motion.div>
          )}

          {activeTab === 'calendar' && (
            <motion.div 
              key="calendar"
              initial={{ opacity: 0, x: 20 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: -20 }}
              className="max-w-6xl mx-auto"
            >
              <header className="mb-8 flex justify-between items-center">
                <div>
                  <h2 className="text-3xl font-bold text-[#001B3D]">Calendário de Agendamento</h2>
                  <p className="text-gray-500">Visualize e gerencie suas publicações futuras.</p>
                </div>
                <div className="flex items-center gap-4 bg-white p-2 rounded-2xl border border-gray-100 shadow-sm">
                  <button 
                    onClick={() => setCurrentDate(new Date(currentDate.getFullYear(), currentDate.getMonth() - 1, 1))}
                    className="p-2 hover:bg-gray-50 rounded-xl transition-all"
                  >
                    <ChevronLeft size={20} />
                  </button>
                  <span className="font-bold text-sm min-w-[120px] text-center">
                    {monthNames[currentDate.getMonth()]} {currentDate.getFullYear()}
                  </span>
                  <button 
                    onClick={() => setCurrentDate(new Date(currentDate.getFullYear(), currentDate.getMonth() + 1, 1))}
                    className="p-2 hover:bg-gray-50 rounded-xl transition-all"
                  >
                    <ChevronRight size={20} />
                  </button>
                </div>
              </header>

              <div className="bg-white rounded-3xl border border-gray-100 shadow-sm overflow-hidden">
                <div className="grid grid-cols-7 border-b border-gray-50">
                  {["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"].map(day => (
                    <div key={day} className="p-4 text-center text-[10px] font-bold text-gray-400 uppercase tracking-widest">
                      {day}
                    </div>
                  ))}
                </div>
                <div className="grid grid-cols-7">
                  {getDaysInMonth(currentDate).map((day, idx) => {
                    const dayPosts = day ? scheduledPosts.filter(p => {
                      const postDate = new Date(p.scheduled_at);
                      return postDate.getDate() === day.getDate() && 
                             postDate.getMonth() === day.getMonth() && 
                             postDate.getFullYear() === day.getFullYear();
                    }) : [];

                    return (
                      <div 
                        key={idx} 
                        className={cn(
                          "min-h-[140px] p-2 border-r border-b border-gray-50 flex flex-col gap-2 transition-all",
                          !day ? "bg-gray-50/50" : "hover:bg-gray-50/30"
                        )}
                      >
                        {day && (
                          <>
                            <span className={cn(
                              "text-xs font-semibold w-6 h-6 flex items-center justify-center rounded-full",
                              day.toDateString() === new Date().toDateString() ? "bg-[#001B3D] text-white" : "text-gray-400"
                            )}>
                              {day.getDate()}
                            </span>
                            <div className="flex-1 space-y-1 overflow-y-auto max-h-[100px] scrollbar-hide">
                              {dayPosts.map(post => (
                                <div 
                                  key={post.id} 
                                  className={cn(
                                    "p-1.5 rounded-lg text-[9px] font-medium flex items-center gap-1.5 border truncate",
                                    post.status === 'pending' ? "bg-yellow-50 border-yellow-100 text-yellow-700" :
                                    post.status === 'success' ? "bg-green-50 border-green-100 text-green-700" :
                                    "bg-red-50 border-red-100 text-red-700"
                                  )}
                                >
                                  <div className="w-1.5 h-1.5 rounded-full bg-current flex-shrink-0" />
                                  <span className="truncate">@{post.account.username}</span>
                                  <span className="ml-auto opacity-60">
                                    {new Date(post.scheduled_at).getHours()}:{new Date(post.scheduled_at).getMinutes().toString().padStart(2, '0')}
                                  </span>
                                </div>
                              ))}
                            </div>
                          </>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            </motion.div>
          )}

          {activeTab === 'analytics' && (
            <motion.div 
              key="analytics"
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -10 }}
              className="h-full"
            >
              <Analytics accounts={accounts} onBack={() => setActiveTab('dashboard')} />
            </motion.div>
          )}

          {activeTab === 'management' && (
            <motion.div 
              key="management"
              initial={{ opacity: 0, x: 20 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: -20 }}
              className="h-full"
            >
              <Management accounts={accounts} onBack={() => setActiveTab('dashboard')} />
            </motion.div>
          )}

          {activeTab === 'accounts' && (
            <motion.div 
              key="accounts"
              initial={{ opacity: 0, x: 20 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: -20 }}
              className="max-w-3xl mx-auto"
            >
              <header className="mb-8 flex justify-between items-start">
                <div>
                  <h2 className="text-3xl font-bold text-[#001B3D]">Contas</h2>
                  <p className="text-gray-500">Gerencie seus tokens de acesso do Instagram.</p>
                </div>
                <div className="bg-amber-50 p-4 rounded-2xl border border-amber-100 max-w-xs">
                  <h4 className="text-xs font-bold text-amber-800 uppercase mb-1 flex items-center gap-1">
                    <AlertCircle size={14} /> Precisando atualizar?
                  </h4>
                  <p className="text-[10px] text-amber-700 leading-tight">
                    Se o post falhar com "Token Expirado", você deve remover a conta abaixo e adicioná-la novamente com um novo token gerado no Facebook Developers.
                  </p>
                </div>
              </header>

              <div className="bg-white p-8 rounded-3xl border border-gray-100 shadow-sm mb-8">
                <div className="flex items-center justify-between mb-6">
                  <h3 className="font-semibold text-gray-900 flex items-center gap-2">
                    <Plus size={20} />
                    Conectar Nova Conta
                  </h3>
                  <a 
                    href="https://developers.facebook.com/tools/explorer/" 
                    target="_blank" 
                    rel="noopener noreferrer"
                    className="text-[10px] font-bold text-blue-600 hover:underline flex items-center gap-1"
                  >
                    <ExternalLink size={12} /> Gerador de Token (Meta)
                  </a>
                </div>
                <div className="space-y-4">
                  <div>
                    <label className="block text-xs font-semibold text-gray-400 uppercase tracking-wider mb-2">Access Token do Instagram</label>
                    <textarea 
                      value={newAccessToken || ''}
                      onChange={(e) => setNewAccessToken(e.target.value)}
                      className="w-full px-4 py-3 rounded-xl border border-gray-100 bg-gray-50 focus:bg-white focus:outline-none focus:ring-2 focus:ring-black/5 transition-all min-h-[100px] font-mono text-xs"
                      placeholder="Insira o token de acesso de longa duração aqui..."
                    />
                    <p className="mt-2 text-[10px] text-gray-400 leading-relaxed">
                      O token deve ter as permissões: <code className="bg-gray-100 px-1 rounded">instagram_basic</code>, <code className="bg-gray-100 px-1 rounded">instagram_content_publish</code>, <code className="bg-gray-100 px-1 rounded">instagram_manage_insights</code>, <code className="bg-gray-100 px-1 rounded">pages_read_engagement</code> e <code className="bg-gray-100 px-1 rounded">pages_show_list</code>. 
                      <strong className="text-gray-600 ml-1">Considere usar um Token de Longa Duração (60 dias) para evitar deslogar com frequência.</strong>
                    </p>
                  </div>
                  {addAccountError && (
                    <div className="p-3 bg-red-50 text-red-600 text-sm rounded-xl flex items-center gap-2">
                      <AlertCircle size={16} />
                      {addAccountError}
                    </div>
                  )}
                  <button 
                    onClick={addAccount}
                    disabled={isAddingAccount || !newAccessToken}
                    className="w-full py-4 bg-[#001B3D] text-white rounded-xl font-semibold hover:bg-[#002B5B] transition-colors disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center gap-2"
                  >
                    {isAddingAccount ? <Loader2 size={18} className="animate-spin" /> : <Plus size={18} />}
                    Validar e Adicionar Conta
                  </button>
                </div>
              </div>

              <div className="space-y-4">
                <div className="flex items-center justify-between px-2">
                  <h3 className="font-semibold text-gray-900">Suas Contas ({accounts.length})</h3>
                  <button 
                    onClick={() => verifyAllTokens(accounts)}
                    className="text-[10px] font-bold text-blue-600 uppercase tracking-wider hover:underline flex items-center gap-1"
                  >
                    <Loader2 size={12} className={Object.values(tokenStatus).some((s: any) => s.loading) ? "animate-spin" : ""} />
                    Verificar Tokens
                  </button>
                </div>
                {accounts.map(acc => (
                  <div key={acc.id} className="bg-white p-4 rounded-2xl border border-gray-100 shadow-sm flex items-center justify-between">
                    <div className="flex items-center gap-4">
                      <img 
                        src={acc.profilePictureUrl} 
                        alt={acc.username} 
                        className="w-12 h-12 rounded-full bg-gray-100"
                        referrerPolicy="no-referrer"
                      />
                      <div>
                        <p className="font-semibold text-gray-900">@{acc.username}</p>
                        <div className="flex items-center gap-2 mt-1">
                          <Instagram size={12} className="text-pink-600" />
                          <span className="text-[10px] text-gray-400 font-mono truncate max-w-[150px]">{acc.instagramBusinessId}</span>
                        </div>
                        <div className="mt-2">
                          {tokenStatus[acc.accessToken]?.loading ? (
                            <span className="text-[9px] bg-gray-100 text-gray-500 px-2 py-0.5 rounded-full flex items-center gap-1 w-fit">
                              <Loader2 size={10} className="animate-spin" /> Verificando...
                            </span>
                          ) : tokenStatus[acc.accessToken]?.valid ? (
                            <span className="text-[9px] bg-green-100 text-green-600 px-2 py-0.5 rounded-full flex items-center gap-1 w-fit">
                              <CheckCircle2 size={10} /> Token Válido
                            </span>
                          ) : (
                            <span className="text-[9px] bg-red-100 text-red-600 px-2 py-0.5 rounded-full flex items-center gap-1 w-fit">
                              <AlertCircle size={10} /> Token Expirado/Inválido
                            </span>
                          )}
                        </div>
                      </div>
                    </div>
                    <button 
                      onClick={() => removeAccount(acc.id)}
                      className="p-2 text-gray-300 hover:text-red-500 hover:bg-red-50 rounded-lg transition-all"
                    >
                      <Trash2 size={18} />
                    </button>
                  </div>
                ))}
              </div>
            </motion.div>
          )}

          {activeTab === 'post' && (
            <motion.div 
              key="post"
              initial={{ opacity: 0, x: 20 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: -20 }}
              className="max-w-6xl mx-auto grid grid-cols-1 lg:grid-cols-3 gap-8"
            >
              <div className="lg:col-span-2 space-y-6">
                <header className="mb-8">
                  <h2 className="text-3xl font-bold text-[#001B3D]">Nova Publicação</h2>
                  <p className="text-gray-500">Crie e agende conteúdo para suas redes.</p>
                </header>

                <div className="bg-white p-8 rounded-3xl border border-gray-100 shadow-sm space-y-6">
                  {/* Account Selector */}
                  <div className="relative">
                    <label className="block text-xs font-semibold text-gray-400 uppercase tracking-wider mb-3">Selecione as Contas</label>
                    
                    {accounts.length === 0 ? (
                      <p className="text-sm text-gray-400 italic">Nenhuma conta disponível. Adicione uma na aba Contas.</p>
                    ) : (
                      <div className="space-y-4">
                        {/* Dropdown Trigger */}
                        <div className="relative">
                          <button
                            type="button"
                            onClick={() => setIsAccountDropdownOpen(!isAccountDropdownOpen)}
                            className="w-full flex items-center justify-between px-4 py-3 rounded-xl border border-gray-100 bg-gray-50 hover:bg-white hover:border-gray-200 focus:outline-none focus:ring-2 focus:ring-black/5 transition-all text-sm"
                          >
                            <span className="text-gray-600">
                              {selectedAccountIds.length === 0 
                                ? "Escolher contas..." 
                                : `${selectedAccountIds.length} conta(s) selecionada(s)`}
                            </span>
                            <ChevronDown size={18} className={cn("text-gray-400 transition-transform", isAccountDropdownOpen && "rotate-180")} />
                          </button>

                          {/* Dropdown List */}
                          <AnimatePresence>
                            {isAccountDropdownOpen && (
                              <>
                                <div 
                                  className="fixed inset-0 z-10" 
                                  onClick={() => setIsAccountDropdownOpen(false)} 
                                />
                                <motion.div
                                  initial={{ opacity: 0, y: -10 }}
                                  animate={{ opacity: 1, y: 0 }}
                                  exit={{ opacity: 0, y: -10 }}
                                  className="absolute left-0 right-0 mt-2 bg-white border border-gray-100 rounded-2xl shadow-xl z-20 overflow-hidden max-h-60 overflow-y-auto"
                                >
                                  {accounts.map(acc => {
                                    const isSelected = selectedAccountIds.includes(acc.id);
                                    return (
                                      <button
                                        key={acc.id}
                                        type="button"
                                        onClick={() => {
                                          setSelectedAccountIds(prev => 
                                            isSelected ? prev.filter(id => id !== acc.id) : [...prev, acc.id]
                                          );
                                        }}
                                        className="w-full flex items-center gap-3 px-4 py-3 hover:bg-gray-50 transition-colors border-b border-gray-50 last:border-0 group"
                                      >
                                        <div className={cn(
                                          "w-5 h-5 rounded-md border flex items-center justify-center transition-all",
                                          isSelected ? "bg-green-500 border-green-500" : "border-gray-200 group-hover:border-gray-300"
                                        )}>
                                          {isSelected && <Check size={12} className="text-white" />}
                                        </div>
                                        <img src={acc.profilePictureUrl} className="w-8 h-8 rounded-full bg-gray-100" referrerPolicy="no-referrer" />
                                        <div className="text-left">
                                          <p className="text-sm font-semibold text-gray-900">@{acc.username}</p>
                                          <p className="text-[10px] text-gray-400">ID: {acc.instagramBusinessId}</p>
                                        </div>
                                      </button>
                                    );
                                  })}
                                </motion.div>
                              </>
                            )}
                          </AnimatePresence>
                        </div>

                        {/* Selected Tags Below */}
                        <div className="flex flex-wrap gap-2">
                          <AnimatePresence mode="popLayout">
                            {selectedAccountIds.map(id => {
                              const acc = accounts.find(a => a.id === id);
                              if (!acc) return null;
                              return (
                                <motion.div 
                                  key={id}
                                  initial={{ opacity: 0, scale: 0.8 }}
                                  animate={{ opacity: 1, scale: 1 }}
                                  exit={{ opacity: 0, scale: 0.8 }}
                                  className="flex items-center gap-1.5 bg-[#001B3D] text-white px-3 py-1.5 rounded-full text-[10px] font-medium shadow-sm"
                                >
                                  <img src={acc.profilePictureUrl} className="w-4 h-4 rounded-full" referrerPolicy="no-referrer" />
                                  <span>@{acc.username}</span>
                                  <button 
                                    onClick={() => setSelectedAccountIds(prev => prev.filter(i => i !== id))}
                                    className="ml-1 hover:text-red-400 transition-colors"
                                  >
                                    ×
                                  </button>
                                </motion.div>
                              );
                            })}
                          </AnimatePresence>
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Media Type */}
                  <div>
                    <label className="block text-xs font-semibold text-gray-400 uppercase tracking-wider mb-3">Tipo de Postagem</label>
                    <div className="grid grid-cols-4 gap-2 md:gap-3">
                      {[
                        { id: 'IMAGE', label: 'Feed (Foto)', icon: ImageIcon },
                        { id: 'CAROUSEL', label: 'Carrossel', icon: LayoutGrid },
                        { id: 'REELS', label: 'Reels', icon: Video },
                        { id: 'STORY', label: 'Stories', icon: Layers },
                      ].map(type => (
                        <button
                          key={type.id}
                          onClick={() => setPostType(type.id as PostData['mediaType'])}
                          className={cn(
                            "flex flex-col items-center justify-center p-4 rounded-2xl border transition-all gap-2",
                            postType === type.id 
                              ? "bg-black text-white border-black shadow-lg shadow-black/10" 
                              : "bg-gray-50 text-gray-500 border-transparent hover:bg-gray-100"
                          )}
                        >
                          <type.icon size={20} />
                          <span className="text-[10px] font-bold uppercase tracking-tight">{type.label}</span>
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Media URL / Upload */}
                  {(postType !== 'CAROUSEL' && postType !== 'STORY') ? (
                    <div>
                      <label className="block text-xs font-semibold text-gray-400 uppercase tracking-wider mb-2">Mídia (Imagem ou Vídeo)</label>
                      <div className="space-y-3">
                        <div className="flex gap-2">
                          <input 
                            type="url" 
                            value={postMediaUrl || ''}
                            onChange={(e) => setPostMediaUrl(e.target.value)}
                            className="flex-1 px-4 py-3 rounded-xl border border-gray-100 bg-gray-50 focus:bg-white focus:outline-none focus:ring-2 focus:ring-black/5 transition-all text-sm"
                            placeholder="Cole o link do vídeo (Litterbox, Catbox, Dropbox, Google Drive) ou use o upload abaixo..."
                          />
                          {postMediaUrl && !postMediaUrl.includes('firebasestorage') && !postMediaUrl.includes('googleapi') && (
                            <button
                              type="button"
                              onClick={() => handleIngestUrl(postMediaUrl, 'post')}
                              disabled={isIngestingLink}
                              className="px-4 py-3 bg-black text-white rounded-xl hover:bg-gray-800 transition-colors text-xs font-bold shrink-0 flex items-center gap-1.5 disabled:opacity-50"
                              title="Otimizar e re-hospedar este link para o Instagram"
                            >
                              {isIngestingLink ? (
                                <>
                                  <Loader2 className="animate-spin" size={14} />
                                  <span>Processando...</span>
                                </>
                              ) : (
                                <>
                                  <CheckCircle2 size={14} />
                                  <span>Otimizar Link</span>
                                </>
                              )}
                            </button>
                          )}
                        </div>

                        {ingestStatus && (
                          <div className={cn(
                            "p-2.5 rounded-xl text-xs font-medium border flex items-center gap-2",
                            ingestStatus.includes('✅') ? "bg-green-50 text-green-700 border-green-100" : "bg-blue-50 text-blue-700 border-blue-100"
                          )}>
                            <span>{ingestStatus}</span>
                          </div>
                        )}

                        {postMediaUrl && postMediaUrl.includes('/uploads/') && (
                          <div className="space-y-2">
                            <div className="p-3 bg-gray-50 rounded-xl border border-gray-100 flex items-center justify-between">
                              <div className="flex flex-col gap-1 overflow-hidden">
                                <span className="text-[10px] font-bold text-gray-400 uppercase">URL do Arquivo Gerada e Válida:</span>
                                <span className="text-[10px] text-blue-600 truncate">{postMediaUrl}</span>
                              </div>
                              <a 
                                href={postMediaUrl} 
                                target="_blank" 
                                rel="noopener noreferrer"
                                className="p-2 text-blue-600 hover:bg-blue-50 rounded-lg transition-colors"
                                title="Abrir em nova aba"
                              >
                                <ExternalLink size={14} />
                              </a>
                            </div>
                            <div className="p-3 bg-green-50 rounded-xl border border-green-100 flex items-start gap-2">
                              <CheckCircle2 className="text-green-600 shrink-0 mt-0.5" size={14} />
                              <div className="space-y-1">
                                <p className="text-[10px] text-green-800 leading-tight">
                                  <strong>Arquivo Pronto:</strong> Seu vídeo/imagem foi processado e armazenado com formato e cabeçalhos 100% aceitos pelo Instagram Graph API.
                                </p>
                              </div>
                            </div>
                          </div>
                        )}

                        <div className="p-3 bg-gray-50 rounded-xl border border-gray-100 space-y-1.5">
                          <label className="text-[10px] font-bold text-gray-500 uppercase tracking-wider flex items-center gap-1.5">
                            <CalendarIcon size={12} />
                            Excluir arquivo do servidor em
                          </label>
                          <input
                            type="date"
                            value={mediaExpiryDate}
                            min={new Date().toISOString().split('T')[0]}
                            onChange={(e) => setMediaExpiryDate(e.target.value)}
                            className="w-full px-3 py-2 rounded-lg border border-gray-200 bg-white text-xs focus:outline-none focus:ring-2 focus:ring-black/5"
                          />
                          <p className="text-[10px] text-gray-400 leading-tight">
                            Se nenhuma data for escolhida, o arquivo é apagado automaticamente 30 dias após o upload.
                          </p>
                        </div>

                        <div className="relative group">
                          <input 
                            type="file" 
                            accept="image/*,video/*"
                            onChange={(e) => handleFileUpload(e, 'post')}
                            disabled={isUploading}
                            className="absolute inset-0 w-full h-full opacity-0 cursor-pointer z-10 disabled:cursor-not-allowed"
                          />
                          <div className={cn(
                            "w-full py-6 px-4 border-2 border-dashed border-gray-200 rounded-2xl flex flex-col items-center justify-center gap-2 transition-all",
                            isUploading ? "bg-gray-50 border-gray-300" : "group-hover:border-black/20 group-hover:bg-gray-50"
                          )}>
                            {isUploading ? (
                              <div className="flex flex-col items-center gap-2 w-full max-w-[200px]">
                                <div className="relative w-full h-2 bg-gray-200 rounded-full overflow-hidden">
                                  <motion.div 
                                    className="absolute inset-y-0 left-0 bg-black" 
                                    initial={{ width: 0 }}
                                    animate={{ width: `${uploadProgress}%` }}
                                  />
                                </div>
                                <span className="text-[10px] font-bold text-black uppercase tracking-tight">
                                  Subindo: {uploadProgress}%
                                </span>
                                <Loader2 className="text-black animate-spin" size={20} />
                                {uploadProgress === 0 && (
                                  <span className="text-[9px] text-gray-500 text-center px-4 animate-pulse">
                                    Preparando envio seguro...
                                  </span>
                                )}
                              </div>
                            ) : (
                              <Upload className="text-gray-400 group-hover:text-black transition-colors" size={24} />
                            )}
                            <div className="text-center">
                              {uploadError && (
                                <p className="text-[10px] text-red-500 font-bold mb-2 p-2 bg-red-50 rounded-lg">
                                  Erro: {uploadError}
                                </p>
                              )}
                              <p className="text-xs font-bold text-gray-900 uppercase tracking-tight">
                                {isUploading ? "Aguarde..." : "Fazer Upload do Arquivo (Recomendado)"}
                              </p>
                              <p className="text-[10px] text-gray-400">Clique para selecionar o vídeo (.mp4 / .mov) direto do seu computador/celular</p>
                            </div>
                          </div>
                        </div>
                      </div>
                      
                      <div className="mt-3 p-4 bg-amber-50/70 rounded-2xl border border-amber-200/60">
                        <p className="text-[10px] font-bold text-amber-800 uppercase tracking-wider mb-1 flex items-center gap-1.5">
                          <AlertCircle size={12} />
                          Por que links externos (Dropbox/Google Drive/Litterbox) costumam dar erro?
                        </p>
                        <p className="text-[10px] text-amber-800 leading-relaxed">
                          O Instagram exige um link direto com cabeçalho <code>video/mp4</code> e permissão pública sem redirecionamentos. 
                          O jeito <strong>100% à prova de falhas</strong> é clicar em <strong>"Fazer Upload do Arquivo"</strong> acima. 
                          Se você colar um link externo, o nosso servidor agora baixa e otimiza o vídeo automaticamente antes de enviar ao Instagram!
                        </p>
                      </div>
                    </div>
                  ) : (
                    <div>
                      <label className="block text-xs font-semibold text-gray-400 uppercase tracking-wider mb-2">
                        {postType === 'STORY' ? 'Mídias do Story (Serão postadas individualmente)' : 'Fotos do Carrossel (Mínimo 2, Máximo 10)'}
                      </label>
                      <div className="space-y-4">
                        {/* Multi-media Grid with Upload */}
                        <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                          {carouselUrls.map((url, index) => (
                            <div key={index} className="relative group aspect-square rounded-xl overflow-hidden border border-gray-100 bg-gray-50 flex items-center justify-center">
                              {/\.(mp4|mov|avi|wmv|m4v)($|\?)/i.test(url) ? (
                                <div className="w-full h-full bg-black flex items-center justify-center">
                                  <Video size={24} className="text-white/50" />
                                </div>
                              ) : (
                                <img 
                                  src={url} 
                                  className="w-full h-full object-cover" 
                                  referrerPolicy="no-referrer"
                                  onError={(e) => {
                                    e.currentTarget.style.display = 'none';
                                    const parent = e.currentTarget.parentElement;
                                    if (parent) {
                                      const errorText = document.createElement('div');
                                      errorText.id = `error-item-${index}`;
                                      errorText.className = 'p-2 text-[8px] text-red-500 break-all text-center';
                                      errorText.innerText = 'URL Inválida ou Bloqueada';
                                      parent.appendChild(errorText);
                                    }
                                  }} 
                                />
                              )}
                              <button 
                                onClick={() => setCarouselUrls(prev => prev.filter((_, i) => i !== index))}
                                className="absolute top-1 right-1 p-1.5 bg-red-500 text-white rounded-lg opacity-100 sm:opacity-0 sm:group-hover:opacity-100 transition-opacity"
                              >
                                <X size={12} />
                              </button>
                              <div className="absolute bottom-1 left-1 bg-black/50 text-white text-[10px] px-1.5 py-0.5 rounded-md backdrop-blur-sm shadow-sm">
                                {index + 1}
                              </div>
                            </div>
                          ))}
                          
                          {carouselUrls.length < 10 && (
                            <div className={cn(
                              "relative group aspect-square border-2 border-dashed border-gray-200 rounded-xl flex flex-col items-center justify-center gap-1 hover:border-black/20 hover:bg-gray-50 transition-all cursor-pointer",
                              isUploadingCarousel && "bg-gray-50 border-gray-300"
                            )}>
                              <input 
                                type="file" 
                                accept="image/*,video/*"
                                onChange={(e) => handleFileUpload(e, 'carousel')}
                                disabled={isUploadingCarousel}
                                className="absolute inset-0 w-full h-full opacity-0 cursor-pointer z-10"
                              />
                              {isUploadingCarousel ? (
                                <div className="flex flex-col items-center gap-1 px-2 text-center">
                                  <div className="w-full h-1 bg-gray-200 rounded-full overflow-hidden mb-1">
                                    <motion.div 
                                      className="h-full bg-black" 
                                      initial={{ width: 0 }}
                                      animate={{ width: `${uploadProgress}%` }}
                                    />
                                  </div>
                                  <span className="text-[8px] font-bold text-black uppercase">{uploadProgress === 0 ? 'Iniciando...' : `${uploadProgress}%`}</span>
                                  <Loader2 className="text-black animate-spin" size={14} />
                                </div>
                              ) : (
                                <>
                                  <Upload size={20} className="text-gray-400 group-hover:text-black transition-colors" />
                                  <span className="text-[10px] font-bold text-gray-400 uppercase">Upload</span>
                                </>
                              )}
                            </div>
                          )}
                        </div>

                        {/* Link Input below upload section */}
                        <div className="flex gap-2">
                          <input 
                            type="url" 
                            id="multi-media-link-input"
                            className="flex-1 px-4 py-3 rounded-xl border border-gray-100 bg-gray-50 focus:bg-white focus:outline-none focus:ring-2 focus:ring-black/5 transition-all text-sm"
                            placeholder="Ou cole o link direto da imagem ou vídeo..."
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') {
                                e.preventDefault();
                                const val = (e.target as HTMLInputElement).value;
                                if (val) {
                                  setCarouselUrls(prev => {
                                    const trimmed = val.trim();
                                    if (trimmed && !prev.includes(trimmed)) {
                                      return [...prev, trimmed];
                                    }
                                    return prev;
                                  });
                                  (e.target as HTMLInputElement).value = '';
                                }
                              }
                            }}
                          />
                          <button 
                            onClick={() => {
                              const input = document.getElementById('multi-media-link-input') as HTMLInputElement;
                              if (input.value) {
                                const trimmed = input.value.trim();
                                if (trimmed && !carouselUrls.includes(trimmed)) {
                                  setCarouselUrls(prev => [...prev, trimmed]);
                                }
                                input.value = '';
                              }
                            }}
                            className="p-3 bg-black text-white rounded-xl hover:bg-gray-800 transition-colors flex items-center justify-center aspect-square"
                            title="Adicionar link à lista"
                          >
                            <Plus size={20} />
                          </button>
                        </div>

                        <div className="p-3 bg-amber-50 rounded-xl border border-amber-100">
                          <p className="text-[10px] text-amber-700 leading-tight">
                            <strong>Nota:</strong> {postType === 'STORY' ? 'As mídias do Story serão publicadas uma por uma.' : 'Para o Carrossel, selecione de 2 a 10 fotos ou vídeos.'}
                          </p>
                        </div>
                      </div>
                    </div>
                  )}

                  {/* Cover Image URL / Upload (Only for Video/Reels) */}
                  {(postType === 'VIDEO' || postType === 'REELS') && (
                    <div>
                      <label className="block text-xs font-semibold text-gray-400 uppercase tracking-wider mb-2">Capa do Vídeo (Opcional)</label>
                      <div className="space-y-3">
                        <div className="flex gap-2">
                          <input 
                            type="url" 
                            value={postCoverUrl || ''}
                            onChange={(e) => setPostCoverUrl(e.target.value)}
                            className="flex-1 px-4 py-3 rounded-xl border border-gray-100 bg-gray-50 focus:bg-white focus:outline-none focus:ring-2 focus:ring-black/5 transition-all text-sm"
                            placeholder="Link da imagem de capa ou use o upload abaixo"
                          />
                        </div>
                        
                        <div className="relative group">
                          <input 
                            type="file" 
                            accept="image/*"
                            onChange={(e) => handleFileUpload(e, 'cover')}
                            disabled={isUploadingCover}
                            className="absolute inset-0 w-full h-full opacity-0 cursor-pointer z-10 disabled:cursor-not-allowed"
                          />
                          <div className={cn(
                            "w-full py-4 px-4 border-2 border-dashed border-gray-200 rounded-2xl flex flex-col items-center justify-center gap-2 transition-all",
                            isUploadingCover ? "bg-gray-50 border-gray-300" : "group-hover:border-black/20 group-hover:bg-gray-50"
                          )}>
                            {isUploadingCover ? (
                              <div className="flex flex-col items-center gap-1">
                                <div className="w-32 h-1.5 bg-gray-200 rounded-full overflow-hidden mb-1">
                                  <motion.div 
                                    className="h-full bg-black" 
                                    initial={{ width: 0 }}
                                    animate={{ width: `${uploadProgress}%` }}
                                  />
                                </div>
                                <span className="text-[10px] font-bold text-black uppercase">{uploadProgress === 0 ? 'Iniciando...' : `${uploadProgress}%`}</span>
                                <Loader2 className="text-black animate-spin" size={16} />
                              </div>
                            ) : (
                              <Upload className="text-gray-400 group-hover:text-black transition-colors" size={20} />
                            )}
                            <div className="text-center">
                              <p className="text-xs font-bold text-gray-900 uppercase tracking-tight">
                                {isUploadingCover ? "Subindo capa..." : "Fazer Upload da Capa"}
                              </p>
                            </div>
                          </div>
                        </div>
                      </div>
                    </div>
                  )}

                  {/* Caption */}
                  {postType !== 'STORY' && (
                    <div>
                      <label className="block text-xs font-semibold text-gray-400 uppercase tracking-wider mb-2">Legenda</label>
                      <textarea 
                        value={postCaption || ''}
                        onChange={(e) => setPostCaption(e.target.value)}
                        className="w-full px-4 py-3 rounded-xl border border-gray-100 bg-gray-50 focus:bg-white focus:outline-none focus:ring-2 focus:ring-black/5 transition-all min-h-[150px]"
                        placeholder="Escreva sua legenda aqui..."
                      />
                    </div>
                  )}

                  {/* Facebook Share Toggle */}
                  <div className="space-y-3">
                    <div className="flex items-center justify-between p-4 bg-blue-50 rounded-2xl border border-blue-100">
                      <div className="flex items-center gap-3">
                        <div className="w-10 h-10 bg-blue-600 rounded-xl flex items-center justify-center text-white">
                          <Facebook size={20} />
                        </div>
                        <div>
                          <p className="text-sm font-semibold text-blue-900">Compartilhar no Facebook</p>
                          <p className="text-xs text-blue-600/70">Postar automaticamente na página vinculada.</p>
                        </div>
                      </div>
                      <button 
                        onClick={() => setShareToFb(!shareToFb)}
                        className={cn(
                          "w-12 h-6 rounded-full transition-all relative",
                          shareToFb ? "bg-blue-600" : "bg-gray-200"
                        )}
                      >
                        <div className={cn(
                          "absolute top-1 w-4 h-4 bg-white rounded-full transition-all",
                          shareToFb ? "left-7" : "left-1"
                        )} />
                      </button>
                    </div>

                    {shareToFb && selectedAccountIds.length > 0 && accounts.filter(a => selectedAccountIds.includes(a.id)).some(a => !a.facebookPageId) && (
                      <div className="p-4 bg-amber-50 rounded-2xl border border-amber-100 flex items-start gap-3">
                        <AlertCircle className="text-amber-600 shrink-0 mt-0.5" size={16} />
                        <div>
                          <p className="text-xs font-bold text-amber-900 uppercase tracking-tight mb-1">Atenção: Sincronização Pendente</p>
                          <p className="text-[10px] text-amber-700 leading-relaxed">
                            Uma ou mais contas selecionadas não possuem informações da Página do Facebook vinculada. 
                            Para que o compartilhamento funcione, você precisa <strong>remover e adicionar a conta novamente</strong> nas Configurações.
                          </p>
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Scheduling Toggle */}
                  <div className="space-y-4">
                    <div className="flex items-center justify-between p-4 bg-purple-50 rounded-2xl border border-purple-100">
                      <div className="flex items-center gap-3">
                        <div className="w-10 h-10 bg-purple-600 rounded-xl flex items-center justify-center text-white">
                          <Settings size={20} />
                        </div>
                        <div>
                          <p className="text-sm font-semibold text-purple-900">Agendar Publicação</p>
                          <p className="text-xs text-purple-600/70">Escolha uma data e hora futura.</p>
                        </div>
                      </div>
                      <button 
                        onClick={() => setIsScheduling(!isScheduling)}
                        className={cn(
                          "w-12 h-6 rounded-full transition-all relative",
                          isScheduling ? "bg-purple-600" : "bg-gray-200"
                        )}
                      >
                        <div className={cn(
                          "absolute top-1 w-4 h-4 bg-white rounded-full transition-all",
                          isScheduling ? "left-7" : "left-1"
                        )} />
                      </button>
                    </div>

                    {isScheduling && (
                      <motion.div 
                        initial={{ opacity: 0, height: 0 }}
                        animate={{ opacity: 1, height: 'auto' }}
                        className="p-4 bg-white border border-purple-100 rounded-2xl"
                      >
                        <label className="block text-xs font-semibold text-gray-400 uppercase tracking-wider mb-2">Data e Hora</label>
                        <input 
                          type="datetime-local" 
                          value={scheduledAt || ''}
                          onChange={(e) => setScheduledAt(e.target.value)}
                          className="w-full px-4 py-3 rounded-xl border border-gray-100 bg-gray-50 focus:bg-white focus:outline-none focus:ring-2 focus:ring-purple-500/20 transition-all"
                        />
                      </motion.div>
                    )}
                  </div>

                  {/* Submit Button */}
                  <button 
                    onClick={handlePost}
                    disabled={isPosting || selectedAccountIds.length === 0}
                    className={cn(
                      "w-full py-5 rounded-2xl font-bold text-lg transition-all shadow-xl flex items-center justify-center gap-3 active:scale-[0.98]",
                      isPosting || selectedAccountIds.length === 0
                        ? "bg-gray-200 text-gray-400 cursor-not-allowed" 
                        : "bg-[#001B3D] text-white hover:bg-[#002B5B] shadow-blue-900/20"
                    )}
                  >
                    {isPosting ? <Loader2 size={24} className="animate-spin" /> : <Send size={24} />}
                    {isPosting ? "Publicando..." : (selectedAccountIds.length === 0 ? "Selecione as contas" : (isScheduling ? "Agendar Publicação" : "Publicar Agora"))}
                  </button>
                </div>
              </div>

              {/* Preview & Status */}
              <div className="space-y-6">
                <h3 className="text-xs font-semibold text-gray-400 uppercase tracking-wider px-2">Prévia do Post</h3>
                <div className="bg-white rounded-3xl border border-gray-100 shadow-sm overflow-hidden sticky top-8">
                  <div className="p-4 border-b border-gray-50 flex items-center gap-3">
                    <div className="w-8 h-8 bg-gray-100 rounded-full" />
                    <span className="text-sm font-semibold">Seu Perfil</span>
                  </div>
                  <div className="aspect-square bg-gray-50 flex items-center justify-center relative">
                    {postMediaUrl ? (
                      <img 
                        src={postMediaUrl} 
                        alt="Preview" 
                        className="w-full h-full object-cover"
                        onError={(e) => (e.currentTarget.src = 'https://picsum.photos/seed/error/400/400')}
                        referrerPolicy="no-referrer"
                      />
                    ) : (
                      <div className="text-gray-300 flex flex-col items-center gap-2">
                        <ImageIcon size={48} />
                        <span className="text-xs">Sem mídia selecionada</span>
                      </div>
                    )}
                    <div className="absolute top-4 right-4 bg-black/50 backdrop-blur-sm text-white px-2 py-1 rounded-lg text-[10px] font-bold uppercase">
                      {postType}
                    </div>
                  </div>
                  <div className="p-4 space-y-3">
                    <div className="flex gap-4">
                      <Instagram size={20} className="text-gray-400" />
                      <Facebook size={20} className="text-gray-400" />
                    </div>
                    <p className="text-sm text-gray-800 line-clamp-3">
                      {postCaption || <span className="text-gray-300 italic">Sua legenda aparecerá aqui...</span>}
                    </p>
                  </div>

                  {/* Posting Status Overlay */}
                  {postStatus.length > 0 && (
                    <div className="p-4 bg-gray-50 border-t border-gray-100">
                      <h4 className="text-[10px] font-bold text-gray-400 uppercase mb-3">Status da Publicação</h4>
                      <div className="space-y-2">
                        {postStatus.map(status => {
                          const account = accounts.find(a => a.id === status.id);
                          return (
                            <div key={status.id} className="flex flex-col bg-white p-3 rounded-xl border border-gray-100 gap-2">
                              <div className="flex items-center justify-between">
                                <span className="text-xs font-medium truncate max-w-[120px]">@{account?.username}</span>
                                {status.status === 'loading' && <Loader2 size={14} className="animate-spin text-gray-400" />}
                                {status.status === 'success' && <CheckCircle2 size={14} className="text-green-500" />}
                                {status.status === 'error' && <AlertCircle size={14} className="text-red-500" />}
                              </div>
                              {status.status === 'error' && status.message && (
                                <div className="space-y-2">
                                  <p className="text-[10px] text-red-500 leading-tight bg-red-50 p-2 rounded-lg">
                                    {status.message}
                                  </p>
                                  {status.message.includes('token') && (
                                    <button 
                                      onClick={() => setActiveTab('accounts')}
                                      className="text-[9px] font-bold text-blue-600 hover:underline block ml-1"
                                    >
                                      Atualizar token na aba Contas →
                                    </button>
                                  )}
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>
              </div>
            </motion.div>
          )}

          {activeTab === 'settings' && (
            <motion.div 
              key="settings"
              initial={{ opacity: 0, x: 20 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: -20 }}
              className="max-w-4xl mx-auto"
            >
              <header className="mb-8">
                <h2 className="text-3xl font-bold text-[#001B3D]">Configurações</h2>
                <p className="text-gray-500">Personalize a aparência e comportamento do sistema.</p>
              </header>

              <div className="space-y-6">
                <div className="bg-white p-8 rounded-3xl border border-gray-100 shadow-sm">
                  <h3 className="text-lg font-bold text-gray-900 mb-6 flex items-center gap-2">
                    <ImageIcon size={20} className="text-blue-500" />
                    Identidade Visual
                  </h3>
                  
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
                    <div className="space-y-4">
                      <label className="block text-xs font-semibold text-gray-400 uppercase tracking-wider">Logo do Sistema</label>
                      <div className="p-6 bg-gray-50 rounded-2xl border border-gray-100 flex items-center justify-center min-h-[160px]">
                        <img 
                          src={logoUrl} 
                          alt="Preview Logo" 
                          className="max-h-24 w-auto object-contain"
                          referrerPolicy="no-referrer"
                        />
                      </div>
                      <p className="text-[10px] text-gray-400">Esta logo será exibida na barra lateral e na tela de login.</p>
                    </div>

                    <div className="space-y-4">
                      <label className="block text-xs font-semibold text-gray-400 uppercase tracking-wider">Alterar Logo</label>
                      <div className="space-y-3">
                        <input 
                          type="url" 
                          value={logoUrl || ''}
                          onChange={(e) => setLogoUrl(e.target.value)}
                          className="w-full px-4 py-3 rounded-xl border border-gray-100 bg-gray-50 focus:bg-white focus:outline-none focus:ring-2 focus:ring-black/5 transition-all text-sm"
                          placeholder="URL da nova logo"
                        />
                        
                        <div className="relative group">
                          <input 
                            type="file" 
                            accept="image/*"
                            onChange={(e) => handleFileUpload(e, 'logo')}
                            disabled={isUploading}
                            className="absolute inset-0 w-full h-full opacity-0 cursor-pointer z-10 disabled:cursor-not-allowed"
                          />
                          <div className={cn(
                            "w-full py-4 px-4 border-2 border-dashed border-gray-200 rounded-2xl flex flex-col items-center justify-center gap-2 transition-all",
                            isUploading ? "bg-gray-50 border-gray-300" : "group-hover:border-black/20 group-hover:bg-gray-50"
                          )}>
                            {isUploading ? (
                              <Loader2 className="text-black animate-spin" size={20} />
                            ) : (
                              <Upload className="text-gray-400 group-hover:text-black transition-colors" size={20} />
                            )}
                            <p className="text-xs font-bold text-gray-900 uppercase tracking-tight">
                              {isUploading ? "Subindo..." : "Subir nova logo"}
                            </p>
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>
                </div>

                <div className="bg-white p-8 rounded-3xl border border-gray-100 shadow-sm">
                  <h3 className="text-lg font-bold text-gray-900 mb-4">Sobre o Sistema</h3>
                  <p className="text-sm text-gray-500 leading-relaxed">
                    Bonsono Social Manager v1.0.0<br />
                    Sistema desenvolvido para gestão integrada de redes sociais.
                  </p>
                </div>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </main>
    </div>
  );
}
