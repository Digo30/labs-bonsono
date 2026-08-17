import React, { useState, useEffect, useMemo, useRef } from 'react';
import { 
  User, 
  Settings, 
  Image as ImageIcon, 
  Video, 
  Check, 
  X, 
  Loader2, 
  ArrowLeft,
  MoreVertical,
  Type,
  LayoutGrid,
  Heart,
  MessageCircle,
  Eye,
  BookOpen,
  Trash2,
  EyeOff,
  ChevronLeft,
  ChevronRight,
  ShieldAlert,
  ChevronDown,
  Instagram,
  Layers,
  Link as LinkIcon,
  MousePointer2,
  Bell
} from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { cn } from '../lib/utils';
import { InstagramAccount } from '../types';

interface ManagementProps {
  accounts: InstagramAccount[];
  onBack?: () => void;
}

export default function Management({ accounts, onBack }: ManagementProps) {
  const [selectedAccount, setSelectedAccount] = useState<InstagramAccount | null>(null);
  const [profile, setProfile] = useState<any>(null);
  const [highlights, setHighlights] = useState<any[]>([]);
  const [stories, setStories] = useState<any[]>([]);
  const [media, setMedia] = useState<any[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editValue, setEditValue] = useState('');
  const [isUpdating, setIsUpdating] = useState(false);
  const [hiddenMediaIds, setHiddenMediaIds] = useState<string[]>([]);
  const [deleteStatus, setDeleteStatus] = useState<Record<string, 'idle' | 'loading' | 'error' | 'success'>>({});
  const [allAccountsStories, setAllAccountsStories] = useState<Record<string, any[]>>({});
  const [accountsInsights, setAccountsInsights] = useState<Record<string, { reach: number, views: number }>>({});
  const [isFetchingAllStories, setIsFetchingAllStories] = useState(false);
  const [isDropdownOpen, setIsDropdownOpen] = useState(false);
  const [notifications, setNotifications] = useState<any[]>([]);
  const [isFetchingNotifications, setIsFetchingNotifications] = useState(false);
  const [isNotificationsOpen, setIsNotificationsOpen] = useState(false);
  
  const totalReach = useMemo(() => {
    if (!profile?.overallInsights?.daily) return 0;
    const reachMetric = profile.overallInsights.daily.find((m: any) => m.name === 'reach');
    return reachMetric?.values?.reduce((acc: number, curr: any) => acc + (curr.value || 0), 0) || 0;
  }, [profile]);

  const totalViews = useMemo(() => {
    if (!profile?.overallInsights?.totals) return 0;
    const metric = profile.overallInsights.totals.find((m: any) => m.name === 'views');
    return metric?.total_value?.value || 0;
  }, [profile]);

  const formatReach = (val: number) => {
    if (val >= 1000) return `${(val / 1000).toFixed(1)}K`;
    return val.toString();
  };

  useEffect(() => {
    if (selectedAccount) {
      fetchData();
      fetchNotifications();
    } else {
      setProfile(null);
      setHighlights([]);
      setStories([]);
      setMedia([]);
      fetchAllStories();
      fetchAllAccountInsights();
      fetchNotifications(); // Fetch all notifications when no account selected
    }
  }, [selectedAccount]);

  const fetchNotifications = async () => {
    const igId = selectedAccount?.id || 'all';
    const accessToken = selectedAccount?.accessToken;
    
    setIsFetchingNotifications(true);
    try {
      let resp;
      if (igId === 'all') {
        resp = await fetch('/api/notifications?igId=all');
      } else {
        resp = await fetch(`/api/notifications/fetch-latest?igId=${igId}&accessToken=${accessToken}`);
      }
      
      const data = await resp.json();
      setNotifications(data.notifications || []);
    } catch (e) {
      console.error('Error fetching notifications:', e);
    } finally {
      setIsFetchingNotifications(false);
    }
  };

  const syncAllNotifications = async () => {
    if (accounts.length === 0) return;
    setIsFetchingNotifications(true);
    try {
      for (const acc of accounts) {
        try {
          await fetch(`/api/notifications/fetch-latest?igId=${acc.id}&accessToken=${acc.accessToken}`);
        } catch (e) {
          console.error(`Error syncing ${acc.username}:`, e);
        }
      }
      fetchNotifications();
    } catch (e) {
      console.error('Error syncing all notifications:', e);
    } finally {
      setIsFetchingNotifications(false);
    }
  };

  const markNotificationRead = async (notificationId: string) => {
    try {
      await fetch('/api/notifications/read', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ notificationId })
      });
      setNotifications(prev => prev.map(n => n.id === notificationId ? { ...n, is_read: 1 } : n));
    } catch (e) {
      console.error('Error marking notification as read:', e);
    }
  };

  const fetchAllAccountInsights = async () => {
    if (accounts.length === 0) return;
    try {
      const insightPromises = accounts.map(async (acc) => {
        try {
          const resp = await fetch(`/api/insights?igId=${acc.id}&accessToken=${acc.accessToken}`);
          const data = await resp.json();
          
          let reach = 0;
          let views = 0;
          
          if (data.daily) {
             const reachMetric = data.daily.find((m: any) => m.name === 'reach');
             reach = reachMetric?.values?.reduce((acc: number, curr: any) => acc + (curr.value || 0), 0) || 0;
          }
          if (data.totals) {
             const viewsMetric = data.totals.find((m: any) => m.name === 'views');
             views = viewsMetric?.total_value?.value || 0;
          }
          
          return { id: acc.id, reach, views };
        } catch (e) {
          console.error(`Error fetching insights for ${acc.username}:`, e);
          return { id: acc.id, reach: 0, views: 0 };
        }
      });

      const results = await Promise.all(insightPromises);
      const insightsMap: Record<string, { reach: number, views: number }> = {};
      results.forEach(res => {
        insightsMap[res.id] = { reach: res.reach, views: res.views };
      });
      setAccountsInsights(insightsMap);
    } catch (error) {
      console.error('Error fetching all account insights:', error);
    }
  };

  const fetchAllStories = async () => {
    if (accounts.length === 0) return;
    setIsFetchingAllStories(true);
    try {
      const storyPromises = accounts.map(async (acc) => {
        try {
          const resp = await fetch(`/api/stories?igId=${acc.id}&accessToken=${acc.accessToken}`);
          const data = await resp.json();
          return { id: acc.id, stories: data.data || [] };
        } catch (e) {
          console.error(`Error fetching stories for ${acc.username}:`, e);
          return { id: acc.id, stories: [] };
        }
      });

      const results = await Promise.all(storyPromises);
      const storiesMap: Record<string, any[]> = {};
      results.forEach(res => {
        if (res.stories.length > 0) {
          storiesMap[res.id] = res.stories;
        }
      });
      setAllAccountsStories(storiesMap);
    } catch (error) {
      console.error('Error fetching all stories:', error);
    } finally {
      setIsFetchingAllStories(false);
    }
  };

  const fetchData = async () => {
    if (!selectedAccount) return;
    setIsLoading(true);
    try {
      const [detailsResp, highlightsResp, mediaResp, insightsResp, storiesResp] = await Promise.all([
        fetch(`/api/account/details?igId=${selectedAccount.id}&accessToken=${selectedAccount.accessToken}`),
        fetch(`/api/highlights?igId=${selectedAccount.id}&accessToken=${selectedAccount.accessToken}`),
        fetch(`/api/insights/posts?igId=${selectedAccount.id}&accessToken=${selectedAccount.accessToken}`),
        fetch(`/api/insights?igId=${selectedAccount.id}&accessToken=${selectedAccount.accessToken}`),
        fetch(`/api/stories?igId=${selectedAccount.id}&accessToken=${selectedAccount.accessToken}`)
      ]);

      const detailsData = await detailsResp.json();
      const highlightsData = await highlightsResp.json();
      const mediaData = await mediaResp.json();
      const insightsData = await insightsResp.json();
      const storiesData = await storiesResp.json();
      const mediaItems = mediaData.posts || [];

      // Calculate Content Type Breakdown percentages based on views/impressions
      const totals = { posts: 0, stories: 0, reels: 0 };
      mediaItems.forEach((item: any) => {
        const views = item.insights?.data?.find((i: any) => i.name === 'impressions' || i.name === 'plays')?.values?.[0]?.value || 0;
        if (item.media_product_type === 'REELS') totals.reels += views;
        else if (item.media_product_type === 'STORY') totals.stories += views;
        else totals.posts += views;
      });

      const grandTotal = totals.posts + totals.stories + totals.reels || 1;
      const breakdown = {
        posts: (totals.posts / grandTotal) * 100,
        stories: (totals.stories / grandTotal) * 100,
        reels: (totals.reels / grandTotal) * 100
      };

      setProfile({
        ...detailsData,
        overallInsights: {
          ...insightsData,
          contentTypeBreakdown: breakdown
        }
      });
      setHighlights(highlightsData.data || []);
      setStories(storiesData.data || []);
      setMedia(mediaItems);
    } catch (error) {
      console.error('Error fetching management data:', error);
    } finally {
      setIsLoading(false);
    }
  };

  // Helper component for drag-to-scroll
  const DraggableRow = ({ children, className }: { children: React.ReactNode, className?: string }) => {
    const scrollRef = useRef<HTMLDivElement>(null);
    const [isDragging, setIsDragging] = useState(false);
    const [startX, setStartX] = useState(0);
    const [scrollLeft, setScrollLeft] = useState(0);
    const [dragDistance, setDragDistance] = useState(0);

    const onMouseDown = (e: React.MouseEvent) => {
      if (!scrollRef.current) return;
      setIsDragging(true);
      setDragDistance(0);
      setStartX(e.pageX - scrollRef.current.offsetLeft);
      setScrollLeft(scrollRef.current.scrollLeft);
    };

    const onMouseUp = (e: React.MouseEvent) => {
      setIsDragging(false);
    };

    const onMouseMove = (e: React.MouseEvent) => {
      if (!isDragging || !scrollRef.current) return;
      
      const x = e.pageX - scrollRef.current.offsetLeft;
      const walk = (x - startX) * 2;
      
      if (Math.abs(walk) > 5) {
        setDragDistance(prev => prev + Math.abs(walk));
        e.preventDefault();
        scrollRef.current.scrollLeft = scrollLeft - walk;
      }
    };

    const onMouseLeave = () => {
      setIsDragging(false);
    };

    const handleClick = (e: React.MouseEvent) => {
      if (dragDistance > 10) {
        e.preventDefault();
        e.stopPropagation();
      }
    };

    const scroll = (direction: 'left' | 'right') => {
      if (!scrollRef.current) return;
      const scrollAmount = 400;
      scrollRef.current.scrollBy({
        left: direction === 'left' ? -scrollAmount : scrollAmount,
        behavior: 'smooth'
      });
    };

    return (
      <div className="relative group/draggable w-full px-4">
        {/* Navigation Buttons */}
        <button 
          type="button"
          onClick={(e) => { e.preventDefault(); e.stopPropagation(); scroll('left'); }}
          className="absolute left-0 top-1/2 -translate-y-1/2 w-10 h-10 bg-white/90 backdrop-blur-sm shadow-xl rounded-full border border-gray-100 flex items-center justify-center text-gray-800 hover:bg-white z-20 opacity-0 group-hover/draggable:opacity-100 transition-opacity active:scale-90 cursor-pointer"
        >
          <ChevronLeft size={20} strokeWidth={3} />
        </button>
        
        <button 
          type="button"
          onClick={(e) => { e.preventDefault(); e.stopPropagation(); scroll('right'); }}
          className="absolute right-0 top-1/2 -translate-y-1/2 w-10 h-10 bg-white/90 backdrop-blur-sm shadow-xl rounded-full border border-gray-100 flex items-center justify-center text-gray-800 hover:bg-white z-20 opacity-0 group-hover/draggable:opacity-100 transition-opacity active:scale-90 cursor-pointer"
        >
          <ChevronRight size={20} strokeWidth={3} />
        </button>

        <div 
          ref={scrollRef}
          onMouseDown={onMouseDown}
          onMouseUp={onMouseUp}
          onMouseMove={onMouseMove}
          onMouseLeave={onMouseLeave}
          onClickCapture={handleClick}
          className={cn(
            "flex items-center gap-4 overflow-x-auto pb-4 pt-2 cursor-grab active:cursor-grabbing select-none scroll-smooth scrollbar-thin scrollbar-thumb-gray-300 scrollbar-track-transparent",
            className
          )}
        >
          {children}
        </div>
      </div>
    );
  };

  const handleUpdateCaption = async (mediaId: string) => {
    if (!selectedAccount) return;
    setIsUpdating(true);
    try {
      const response = await fetch('/api/media/update-caption', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mediaId,
          caption: editValue,
          accessToken: selectedAccount.accessToken
        })
      });

      const data = await response.json();
      if (data.id || data.success) {
        setMedia(prev => prev.map(item => item.id === mediaId ? { ...item, caption: editValue } : item));
        setEditingId(null);
      } else {
        alert('Erro ao atualizar legenda: ' + (data.error?.message || 'Erro desconhecido'));
      }
    } catch (error) {
      console.error('Error updating caption:', error);
      alert('Erro de conexão ao atualizar legenda.');
    } finally {
      setIsUpdating(false);
    }
  };

  const handleDeleteMedia = async (mediaId: string, isStory: boolean = false) => {
    if (!selectedAccount) return;
    const itemType = isStory ? 'este story' : 'esta publicação';
    if (!window.confirm(`Tem certeza que deseja excluir ${itemType}? Esta ação é irreversível no Instagram (se permitido pela sua conta).`)) return;

    setDeleteStatus(prev => ({ ...prev, [mediaId]: 'loading' }));
    try {
      const response = await fetch(`/api/media/${mediaId}?accessToken=${selectedAccount.accessToken}`, {
        method: 'DELETE'
      });
      
      const data = await response.json();
      
      if (data.success === true || data.id) {
        if (isStory) {
          setStories(prev => prev.filter(s => s.id !== mediaId));
        } else {
          setMedia(prev => prev.filter(m => m.id !== mediaId));
        }
        setDeleteStatus(prev => ({ ...prev, [mediaId]: 'success' }));
      } else {
        // Most likely scenario: IG Graph API does not support DELETE for standard apps
        const errorMsg = data.error?.message || 'O Instagram não permite excluir conteúdo através de aplicativos de terceiros via API com as permissões atuais. Por favor, exclua diretamente no aplicativo do Instagram.';
        alert('Restrição da API: ' + errorMsg);
        setDeleteStatus(prev => ({ ...prev, [mediaId]: 'error' }));
      }
    } catch (error) {
      console.error('Error deleting media:', error);
      alert('Erro ao processar solicitação de exclusão.');
      setDeleteStatus(prev => ({ ...prev, [mediaId]: 'error' }));
    }
  };

  const handleHideMedia = (mediaId: string) => {
    setHiddenMediaIds(prev => [...prev, mediaId]);
  };

  if (accounts.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center p-12 text-center bg-white rounded-3xl border border-gray-100 min-h-[400px]">
        <User size={48} className="text-gray-200 mb-4" />
        <h3 className="text-xl font-bold text-gray-900 mb-2">Nenhuma conta conectada</h3>
        <p className="text-gray-500 max-w-xs">Adicione uma conta do Instagram na aba 'Contas' para gerenciar perfis.</p>
      </div>
    );
  }

  // Selection Screen
  if (!selectedAccount) {
    return (
      <div className="max-w-7xl mx-auto space-y-8 pb-12">
        <header className="flex items-center justify-between gap-4">
          <div className="flex-1 text-center sm:text-left">
            <h2 className="text-3xl font-bold text-[#001B3D]">Gerenciar Perfis</h2>
            <p className="text-gray-500">Selecione uma conta para gerenciar publicações e informações.</p>
          </div>
          
          <div className="flex items-center gap-2">
            <button 
              onClick={syncAllNotifications}
              disabled={isFetchingNotifications}
              className="p-3 bg-white hover:bg-gray-100 rounded-2xl transition-colors shadow-sm disabled:opacity-50"
              title="Sincronizar Todas Notificações"
            >
              <Loader2 size={18} className={cn(isFetchingNotifications && "animate-spin")} />
            </button>
            <NotificationBell 
              accounts={accounts}
              notifications={notifications}
              isOpen={isNotificationsOpen}
              setIsOpen={setIsNotificationsOpen}
              isFetching={isFetchingNotifications}
              markRead={markNotificationRead}
              isGlobal={true}
            />
          </div>
        </header>

        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-4 sm:gap-6">
          {accounts.map(acc => {
            const insights = accountsInsights[acc.id] || { reach: 0, views: 0 };
            return (
              <motion.div
                key={acc.id}
                whileHover={{ scale: 1.02, y: -4 }}
                className="bg-white p-3 sm:p-5 rounded-2xl sm:rounded-[2rem] border border-gray-100 shadow-[0_10px_40px_rgb(0,0,0,0.08)] hover:shadow-xl transition-all flex flex-col items-center text-center group relative overflow-hidden h-full"
              >
                <div className="absolute top-0 left-0 w-full h-1 bg-gradient-to-r from-blue-500 to-indigo-600 opacity-0 group-hover:opacity-100 transition-opacity" />
                <div className="relative mb-3 sm:mb-4">
                  <div className="w-12 h-12 sm:w-20 sm:h-20 rounded-full p-0.5 bg-gradient-to-tr from-yellow-400 via-red-500 to-purple-600">
                    <img 
                      src={acc.profilePictureUrl} 
                      className="w-full h-full rounded-full border-2 sm:border-4 border-white object-cover" 
                      referrerPolicy="no-referrer" 
                    />
                  </div>
                  <div className="absolute bottom-0 right-0 bg-green-500 w-3 h-3 sm:w-5 sm:h-5 rounded-full border-2 border-white shadow-sm"></div>
                </div>
                
                <div className="flex flex-col items-center w-full mb-3 mb:mb-4 px-1 min-h-[60px] justify-center">
                  <h3 className="text-[11px] sm:text-sm font-bold text-gray-900 leading-tight break-all">@{acc.username}</h3>
                  <p className="text-gray-400 text-[10px] sm:text-xs font-semibold break-words">{acc.name || 'Conta Business'}</p>
                </div>

                <div className="grid grid-cols-2 w-full gap-2 mb-4 bg-gray-50/50 p-2 rounded-xl border border-gray-100/50">
                  <div className="text-center">
                    <p className="text-[10px] sm:text-xs font-bold text-[#1A73E8]">{formatReach(insights.reach)}</p>
                    <p className="text-[8px] sm:text-[9px] font-black text-gray-400 uppercase tracking-tighter">Alcance</p>
                  </div>
                  <div className="text-center">
                    <p className="text-[10px] sm:text-xs font-bold text-[#E1306C]">{formatReach(insights.views)}</p>
                    <p className="text-[8px] sm:text-[9px] font-black text-gray-400 uppercase tracking-tighter">Visualizações</p>
                  </div>
                </div>
                
                <button 
                  onClick={() => setSelectedAccount(acc)}
                  className="w-full mt-auto flex items-center justify-center gap-1 py-1.5 sm:py-2.5 bg-[#001B3D] text-white rounded-lg sm:rounded-2xl hover:bg-black transition-all font-bold text-[8px] sm:text-[10px] uppercase tracking-wider shadow-md active:scale-95"
                >
                  Gerenciar Perfil <ChevronRight size={10} className="sm:w-3 sm:h-3" />
                </button>
              </motion.div>
            );
          })}
        </div>

        {/* Stories Section for all accounts */}
        <section className="space-y-6 pt-12 border-t border-gray-100">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 bg-pink-50 rounded-2xl flex items-center justify-center text-pink-600">
                <Layers size={20} />
              </div>
              <div>
                <h3 className="text-xl font-bold text-[#001B3D]">Stories Ativos</h3>
                <p className="text-xs text-gray-500">Acompanhe os stories postados em todas as suas contas.</p>
              </div>
            </div>
            {isFetchingAllStories && <Loader2 size={18} className="animate-spin text-gray-400" />}
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-8 lg:gap-12">
            {accounts.map(acc => {
              const accountStories = allAccountsStories[acc.id] || [];
              if (accountStories.length === 0 && !isFetchingAllStories) return null;
              
              return (
                <div key={`all-stories-${acc.id}`} className="space-y-4 bg-white p-6 rounded-[2.5rem] border border-gray-100/50 shadow-[0_8px_30px_rgb(0,0,0,0.04)]">
                  <div className="flex items-center gap-3 px-1 pb-4 border-b border-gray-50">
                    <div className="w-10 h-10 rounded-full p-0.5 bg-gradient-to-tr from-yellow-400 via-red-500 to-purple-600 flex-shrink-0">
                      <div className="w-full h-full rounded-full border-2 border-white overflow-hidden bg-gray-50">
                        <img 
                          src={acc.profilePictureUrl} 
                          className="w-full h-full object-cover" 
                          referrerPolicy="no-referrer" 
                        />
                      </div>
                    </div>
                    <div className="flex flex-col min-w-0">
                      <span className="text-sm font-bold text-[#101828] leading-none truncate">@{acc.username}</span>
                      <span className="text-[10px] text-[#667085] font-bold uppercase tracking-wider mt-1">{accountStories.length} Ativos</span>
                    </div>
                  </div>

                  <div className="relative group/scroll">
                    <DraggableRow className="pb-4 pt-2 px-1">
                      {accountStories.length > 0 ? (
                        accountStories.map((story: any) => (
                          <motion.div 
                            key={story.id}
                            whileHover={{ scale: 1.02 }}
                            className="flex-shrink-0 relative"
                          >
                            <a 
                              href={story.permalink}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="block pointer-events-auto"
                            >
                              <div className="w-24 h-40 sm:w-28 sm:h-48 rounded-2xl overflow-hidden border-2 border-[#E1306C] p-1 shadow-md bg-white">
                                <img 
                                  src={story.thumbnail_url || story.media_url} 
                                  className="w-full h-full object-cover rounded-xl sm:rounded-2xl"
                                  referrerPolicy="no-referrer"
                                />
                              </div>
                            </a>
                            {story.media_type === 'VIDEO' && (
                              <div className="absolute top-2.5 left-2.5 bg-black/40 backdrop-blur-md p-1.5 rounded-lg text-white pointer-events-none border border-white/10">
                                <Video size={10} />
                              </div>
                            )}
                          </motion.div>
                        ))
                      ) : isFetchingAllStories ? (
                        <div className="flex items-center gap-4">
                          {[1, 2, 3].map(i => (
                            <div key={i} className="w-28 h-48 rounded-2xl bg-gray-50 animate-pulse border border-gray-100" />
                          ))}
                        </div>
                      ) : (
                        <div className="py-12 w-full text-center bg-gray-50/50 rounded-2xl border border-dashed border-gray-200">
                          <p className="text-[10px] text-gray-400 font-black uppercase tracking-[0.2em]">Sem stories ativos</p>
                        </div>
                      )}
                    </DraggableRow>
                  </div>
                </div>
              );
            })}

            {Object.keys(allAccountsStories).length === 0 && !isFetchingAllStories && (
              <div className="bg-white p-12 rounded-[2rem] border border-dashed border-gray-200 text-center flex flex-col items-center justify-center">
                <Layers size={32} className="text-gray-200 mb-3" />
                <p className="text-sm font-medium text-gray-400">Nenhum story ativo encontrado nas contas conectadas no momento.</p>
              </div>
            )}
          </div>
        </section>
      </div>
    );
  }

  return (
    <div className="space-y-8 pb-12">
      {/* Header & Sticky Selector */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 sticky top-0 z-30 bg-[#F8F9FA]/80 backdrop-blur-md py-4 -mx-4 px-4">
        <div className="flex items-center gap-4">
          <button 
            onClick={() => setSelectedAccount(null)}
            className="p-3 bg-white hover:bg-gray-100 rounded-2xl transition-colors shadow-sm"
            title="Voltar para seleção"
          >
            <ArrowLeft size={20} />
          </button>
          <div>
            <h2 className="text-2xl font-bold text-[#001B3D]">Gerenciar Perfil</h2>
            <div className="flex items-center gap-2">
              <span className="text-[10px] font-bold text-gray-400 uppercase tracking-widest">Ativo:</span>
              <span className="text-[10px] font-bold text-blue-600 bg-blue-50 px-2 py-0.5 rounded-full">@{selectedAccount.username}</span>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-4">
          <div className="relative">
            <button 
              onClick={() => setIsDropdownOpen(!isDropdownOpen)}
              className="flex items-center gap-3 bg-white px-4 py-2 rounded-2xl border border-gray-100 shadow-sm hover:shadow-md transition-all min-w-fit justify-between group"
            >
              <div className="flex items-center gap-3">
                <div className="w-8 h-8 rounded-full border border-gray-100 overflow-hidden">
                  <img 
                    src={selectedAccount.profilePictureUrl} 
                    className="w-full h-full object-cover" 
                    referrerPolicy="no-referrer" 
                  />
                </div>
                <span className="text-sm font-bold text-gray-900 group-hover:text-blue-600 transition-colors whitespace-nowrap">
                  @{selectedAccount.username}
                </span>
              </div>
              <ChevronDown size={16} className={cn("text-gray-400 ml-2 transition-transform", isDropdownOpen && "rotate-180")} />
            </button>

            <AnimatePresence>
              {isDropdownOpen && (
                <motion.div 
                  initial={{ opacity: 0, y: 10, scale: 0.95 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={{ opacity: 0, y: 10, scale: 0.95 }}
                  className="absolute right-0 mt-2 w-max min-w-full bg-white rounded-2xl border border-gray-100 shadow-xl z-50 overflow-hidden"
                >
                  <div className="p-2 space-y-1">
                    {accounts.map(acc => (
                      <button
                        key={acc.id}
                        onClick={() => {
                          setSelectedAccount(acc);
                          setIsDropdownOpen(false);
                        }}
                        className={cn(
                          "w-full flex items-center gap-3 p-3 rounded-xl transition-all whitespace-nowrap",
                          selectedAccount.id === acc.id 
                            ? "bg-blue-50 text-blue-600" 
                            : "text-gray-600 hover:bg-gray-50 hover:text-gray-900"
                        )}
                      >
                        <div className="w-8 h-8 rounded-full border border-gray-100 overflow-hidden flex-shrink-0">
                          <img src={acc.profilePictureUrl} className="w-full h-full object-cover" referrerPolicy="no-referrer" />
                        </div>
                        <div className="flex flex-col items-start pr-8">
                          <span className="text-xs font-bold italic">@{acc.username}</span>
                          <span className="text-[10px] text-gray-400">{acc.name || 'Conta Business'}</span>
                        </div>
                        {selectedAccount.id === acc.id && (
                          <div className="ml-auto text-blue-600">
                            <Check size={14} />
                          </div>
                        )}
                      </button>
                    ))}
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          </div>

          <div className="flex items-center gap-4">
            <button 
              onClick={fetchData}
              disabled={isLoading}
              className="p-3 bg-white hover:bg-gray-100 rounded-2xl transition-colors shadow-sm disabled:opacity-50"
              title="Recarregar dados"
            >
              <Loader2 size={18} className={cn(isLoading && "animate-spin")} />
            </button>

            <NotificationBell 
              accounts={accounts}
              notifications={notifications}
              isOpen={isNotificationsOpen}
              setIsOpen={setIsNotificationsOpen}
              isFetching={isFetchingNotifications}
              markRead={markNotificationRead}
              isGlobal={false}
            />
          </div>
        </div>
      </div>

      {isLoading ? (
        <div className="flex flex-col items-center justify-center py-20 bg-white rounded-[3rem] border border-gray-100 shadow-sm">
          <div className="relative mb-6">
            <Loader2 size={48} className="animate-spin text-[#001B3D]" />
            <div className="absolute inset-0 flex items-center justify-center">
              <div className="w-8 h-8 rounded-full border border-gray-100 overflow-hidden">
                <img src={selectedAccount.profilePictureUrl} className="w-full h-full object-cover" referrerPolicy="no-referrer" />
              </div>
            </div>
          </div>
          <p className="text-gray-400 font-bold uppercase tracking-widest text-xs">Sincronizando dados do Instagram...</p>
        </div>
      ) : (
        <>
          {/* Profile Section - Redrawn Layout */}
          <section className="bg-white rounded-[3rem] border border-gray-100 shadow-sm overflow-hidden mb-12">
            <div className="bg-linear-to-br from-[#003B73] via-[#003B73] to-[#00264d] h-52 relative">
               {/* Subtle pattern dots */}
               <div className="absolute inset-0 opacity-[0.1]" style={{ backgroundImage: 'radial-gradient(circle at 2px 2px, white 1px, transparent 0)', backgroundSize: '20px 20px' }} />
               
               <div className={cn(
                 "absolute -bottom-16 left-12 p-1 bg-white rounded-full shadow-xl z-20",
                 stories.length > 0 && "ring-4 ring-pink-500 ring-offset-2 animate-pulse-subtle"
               )}>
                <img 
                  src={profile?.profile_picture_url || selectedAccount?.profilePictureUrl} 
                  className="w-44 h-44 rounded-full bg-gray-100 border-4 border-white object-cover"
                  referrerPolicy="no-referrer"
                />
              </div>

              <div className="absolute bottom-8 left-[17rem]">
                <h3 className="text-3xl font-bold text-white tracking-tight">{profile?.name || selectedAccount?.username}</h3>
              </div>
            </div>
            
            <div className="pt-24 px-12 pb-12">
              <div className="ml-[14.5rem] mt-[-3.5rem] mb-12 flex items-center gap-3">
                <p className="text-[#E1306C] font-bold text-lg">@{profile?.username || selectedAccount?.username}</p>
                <span className="text-[10px] bg-[#E8F0FE] text-[#1A73E8] px-3 py-1 rounded-full font-bold uppercase tracking-wider border border-[#d2e3fc]">Business Account</span>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-12 gap-12">
                {/* Left Side: Bio & Info & Highlights */}
                <div className="lg:col-span-7 space-y-8">
                  <div className="space-y-4">
                    <h4 className="text-sm font-bold text-gray-400 uppercase tracking-[0.2em]">
                      {profile?.category || 'Informações do Perfil'}
                    </h4>
                    <div className="text-gray-700 leading-relaxed text-lg whitespace-pre-line">
                      {profile?.biography || 'Sem biografia definida.'}
                    </div>
                    {profile?.website && (
                      <div className="flex items-center gap-2 text-blue-600 font-bold text-lg">
                        <LinkIcon size={20} />
                        <a href={profile.website} target="_blank" rel="noopener noreferrer" className="hover:underline">
                          {profile.website.replace(/^https?:\/\//, '')}
                        </a>
                      </div>
                    )}
                  </div>

                  <div className="pt-4">
                    <DraggableRow className="pb-4">
                      {highlights.map((h: any) => (
                        <div key={h.id} className="flex flex-col items-center gap-2 flex-shrink-0">
                          <div className="w-16 h-16 rounded-full p-0.5 border-2 border-gray-100 bg-white">
                            <img 
                              src={h.cover_media?.thumbnail_url || h.cover_media?.media_url || '/placeholder-highlight.png'} 
                              className="w-full h-full rounded-full object-cover"
                              referrerPolicy="no-referrer"
                            />
                          </div>
                          <span className="text-[10px] font-bold text-gray-500 max-w-[80px] break-words text-center">{h.name}</span>
                        </div>
                      ))}
                    </DraggableRow>
                  </div>
                  
                  <div className="p-4 bg-amber-50 rounded-2xl border border-amber-100 inline-flex items-center gap-2">
                    <ShieldAlert size={14} className="text-amber-500" />
                    <p className="text-[10px] text-amber-700 font-medium">A Bio deve ser editada diretamente no app do Instagram por limitações de segurança da API.</p>
                  </div>
                </div>

                {/* Right Side: Stats & Reach */}
                <div className="lg:col-span-5 space-y-12">
                  <div className="flex justify-between items-start">
                    <StatCard label="Posts" value={profile?.media_count || 0} />
                    <StatCard label="Seguidores" value={profile?.followers_count || 0} />
                    <StatCard label="Seguindo" value={profile?.follows_count || 0} />
                  </div>
                </div>
              </div>
            </div>
          </section>

          {/* Active Stories Section */}
          {stories.length > 0 && (
            <section className="mb-12 space-y-6">
              <div className="flex items-center justify-between px-2">
                <h4 className="text-[10px] font-bold text-gray-400 uppercase tracking-[0.2em] flex items-center gap-2">
                   <div className="flex items-center gap-2">
                     <div className="w-2 h-2 bg-red-500 rounded-full animate-pulse" />
                     <Instagram size={14} className="text-pink-500" />
                     Stories Ativos
                   </div>
                </h4>
              </div>
              <DraggableRow>
                {stories.map((story: any) => (
                  <motion.div 
                    key={story.id}
                    initial={{ opacity: 0, scale: 0.9 }}
                    animate={{ opacity: 1, scale: 1 }}
                    className="flex-shrink-0 group relative snap-start"
                  >
                    <a 
                      href={story.permalink}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="block cursor-pointer"
                    >
                      <div className="w-24 h-40 rounded-2xl overflow-hidden border-2 border-pink-500 p-0.5 shadow-lg group-hover:scale-105 transition-transform">
                        <div className="w-full h-full rounded-[0.9rem] overflow-hidden bg-gray-100 italic text-[10px] flex items-center justify-center">
                          <img 
                            src={story.thumbnail_url || story.media_url} 
                            className="w-full h-full object-cover"
                            referrerPolicy="no-referrer"
                          />
                        </div>
                      </div>
                    </a>

                    <div className="absolute top-2 right-2 flex flex-col gap-1.5 opacity-0 group-hover:opacity-100 transition-opacity">
                      <button 
                        onClick={(e) => {
                          e.preventDefault();
                          e.stopPropagation();
                          handleDeleteMedia(story.id, true);
                        }}
                        disabled={deleteStatus[story.id] === 'loading'}
                        className="bg-red-500/90 hover:bg-red-600 text-white p-1.5 rounded-lg shadow-lg backdrop-blur-sm disabled:opacity-50"
                        title="Excluir Story"
                      >
                        {deleteStatus[story.id] === 'loading' ? <Loader2 size={10} className="animate-spin" /> : <Trash2 size={10} />}
                      </button>
                    </div>

                    {story.media_type === 'VIDEO' && (
                      <div className="absolute top-2 left-2 bg-black/50 backdrop-blur-sm p-1 rounded-md text-white pointer-events-none">
                        <Video size={10} />
                      </div>
                    )}
                  </motion.div>
                ))}
              </DraggableRow>
            </section>
          )}

          {/* Media Management Section */}
          <section className="space-y-6">
            <div className="flex items-center justify-between px-2">
              <h4 className="text-[10px] font-bold text-gray-400 uppercase tracking-[0.2em] flex items-center gap-2">
                 <Instagram size={12} /> Publicações Recentes
              </h4>
              <div className="text-[10px] text-gray-400 font-medium">
                Mostrando os últimos {media.length} itens
              </div>
            </div>
            
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
              {media.filter(post => !hiddenMediaIds.includes(post.id)).length === 0 ? (
                <div className="col-span-full py-20 text-center bg-white rounded-[3rem] border border-gray-100 italic text-gray-400">
                  Nenhuma publicação recente para exibir.
                </div>
              ) : (
                media.filter(post => !hiddenMediaIds.includes(post.id)).map(post => (
                  <motion.div 
                    layout
                    initial={{ opacity: 0, scale: 0.95 }}
                    animate={{ opacity: 1, scale: 1 }}
                    key={post.id} 
                    className="bg-white rounded-[2rem] border border-gray-100 shadow-sm overflow-hidden flex flex-col group h-full"
                  >
                    <div className="w-full aspect-square relative overflow-hidden">
                      <img 
                        src={post.thumbnail_url || post.media_url} 
                        className="w-full h-full object-cover transition-transform duration-500 group-hover:scale-105"
                        referrerPolicy="no-referrer"
                      />
                      <div className="absolute top-2 right-2 flex gap-1.5 focus-within:opacity-100 opacity-0 group-hover:opacity-100 transition-opacity">
                        <div className="bg-black/60 backdrop-blur-sm text-white px-2 py-0.5 rounded-full text-[8px] font-bold uppercase tracking-widest border border-white/20">
                          {post.media_product_type}
                        </div>
                        <button 
                          onClick={() => handleHideMedia(post.id)}
                          className="bg-white/90 backdrop-blur-sm text-gray-800 p-1.5 rounded-full shadow-lg hover:bg-white transition-all"
                        >
                          <EyeOff size={12} />
                        </button>
                      </div>
                    </div>
                    
                    <div className="p-4 flex-1 flex flex-col">
                      <div className="flex items-center justify-between mb-3 text-[9px] font-bold">
                        <span className="text-gray-400 uppercase tracking-wider">{new Date(post.timestamp).toLocaleDateString()}</span>
                        <div className="flex gap-3">
                          <span className="flex items-center gap-1 text-gray-400">
                            <Eye size={12} /> {post.insights?.data?.find((i: any) => i.name === 'reach')?.values?.[0]?.value || 0}
                          </span>
                          <span className="flex items-center gap-1 text-gray-400">
                            <Heart size={12} /> {post.insights?.data?.find((i: any) => i.name === 'total_interactions')?.values?.[0]?.value || 0}
                          </span>
                        </div>
                      </div>

                      <div className="flex-1 mb-4">
                        {editingId === post.id ? (
                          <div className="space-y-2">
                            <textarea 
                              value={editValue || ''}
                              onChange={(e) => setEditValue(e.target.value)}
                              className="w-full px-3 py-2 rounded-xl border border-gray-100 bg-gray-50 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/20 text-xs min-h-[100px] shadow-inner"
                            />
                            <div className="flex justify-end gap-1.5">
                              <button onClick={() => setEditingId(null)} className="px-3 py-1.5 text-gray-500 hover:bg-gray-100 rounded-lg text-[10px] font-bold uppercase">Cancelar</button>
                              <button onClick={() => handleUpdateCaption(post.id)} className="px-4 py-1.5 bg-black text-white text-[10px] font-bold rounded-lg uppercase">Salvar</button>
                            </div>
                          </div>
                        ) : (
                          <p onClick={() => { setEditingId(post.id); setEditValue(post.caption || ''); }} className="text-[11px] text-gray-600 leading-relaxed line-clamp-4 cursor-pointer hover:text-gray-900 transition-colors">
                            {post.caption || <span className="text-gray-300 italic">Sem legenda...</span>}
                          </p>
                        )}
                      </div>

                      <div className="flex items-center justify-between pt-3 border-t border-gray-50 mt-auto">
                        <button 
                          onClick={() => handleDeleteMedia(post.id)}
                          className="flex items-center gap-1.5 text-red-500 hover:text-red-700 transition-colors text-[9px] font-black uppercase tracking-widest"
                        >
                          <Trash2 size={12} /> Excluir
                        </button>
                        <span className="text-[8px] font-black text-gray-300 uppercase tracking-widest">{post.media_product_type}</span>
                      </div>
                    </div>
                  </motion.div>
                ))
              )}
            </div>
          </section>
        </>
      )}
    </div>
  );
}

function NotificationBell({ accounts, notifications, isOpen, setIsOpen, isFetching, markRead, isGlobal }: any) {
  return (
    <div className="relative">
      <button 
        onClick={() => setIsOpen(!isOpen)}
        className="p-3 bg-white hover:bg-gray-100 rounded-2xl transition-colors shadow-sm relative group"
        title={isGlobal ? "Notificações de Todas as Contas" : "Notificações desta Conta"}
      >
        <Bell size={18} className={cn(isFetching && "animate-pulse")} />
        {notifications.some((n: any) => !n.is_read) && (
          <span className="absolute top-2 right-2 w-2.5 h-2.5 bg-red-500 border-2 border-white rounded-full" />
        )}
      </button>

      <AnimatePresence>
        {isOpen && (
          <motion.div 
            initial={{ opacity: 0, y: 10, scale: 0.95 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 10, scale: 0.95 }}
            className="absolute right-0 mt-2 w-80 max-h-[400px] bg-white rounded-2xl border border-gray-100 shadow-xl z-50 overflow-hidden flex flex-col"
          >
            <div className="p-4 border-b border-gray-50 flex items-center justify-between bg-gray-50/30">
              <div className="flex flex-col">
                <h4 className="text-sm font-bold text-gray-900">Notificações</h4>
                {isGlobal && <span className="text-[8px] font-bold text-blue-600 uppercase tracking-tighter">Todas as Contas</span>}
              </div>
              <span className="text-[10px] font-bold text-gray-400 uppercase tracking-widest">Recentes</span>
            </div>
            
            <div className="overflow-y-auto flex-1 no-scrollbar">
              {notifications.length === 0 ? (
                <div className="p-12 text-center text-gray-400">
                  <div className="w-10 h-10 bg-gray-50 rounded-full flex items-center justify-center mx-auto mb-2">
                     <Bell size={16} className="text-gray-200" />
                  </div>
                  <p className="text-xs">Nenhuma notificação encontrada.</p>
                </div>
              ) : (
                notifications.map((notification: any) => {
                  const targetAccount = accounts.find((a: any) => a.id === notification.ig_id);
                  return (
                    <div 
                      key={notification.id}
                      onClick={() => {
                        if (!notification.is_read) markRead(notification.id);
                        if (notification.permalink) window.open(notification.permalink, '_blank');
                      }}
                      className={cn(
                        "p-4 border-b border-gray-50 hover:bg-gray-50 transition-colors cursor-pointer flex gap-3 group/notif",
                        !notification.is_read && "bg-blue-50/30"
                      )}
                    >
                      <div className="w-10 h-10 rounded-full overflow-hidden flex-shrink-0 border border-gray-100 bg-gray-100 relative">
                        {notification.media_url ? (
                          <img src={notification.media_url} className="w-full h-full object-cover" referrerPolicy="no-referrer" />
                        ) : (
                          <div className="w-full h-full flex items-center justify-center bg-gray-200 text-gray-400">
                            <ImageIcon size={14} />
                          </div>
                        )}
                      </div>
                      <div className="flex-1 min-w-0">
                        {targetAccount && (
                           <div className="mb-1">
                              <span className="text-[9px] font-bold text-blue-500 bg-blue-50 px-1.5 py-0.5 rounded-sm uppercase tracking-tighter">
                                @{targetAccount.username}
                              </span>
                           </div>
                        )}
                        <p className="text-xs text-gray-900 leading-snug">
                          <span className="font-bold">@{notification.username}</span> {
                            notification.type === 'mention' ? 'mencionou você:' : 
                            notification.type === 'tag' ? 'marcou você em uma foto:' :
                            notification.type === 'comment' ? 'comentou na sua foto:' : 
                            'interagiu:'
                          }
                        </p>
                        <p className="text-[10px] text-gray-500 line-clamp-2 mt-1 italic">"{notification.text}"</p>
                        <div className="flex items-center justify-between mt-2">
                          <span className="text-[9px] text-gray-400 font-medium">
                            {new Date(notification.timestamp * 1000).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}
                          </span>
                        </div>
                      </div>
                      {!notification.is_read && (
                        <div className="w-1.5 h-1.5 bg-blue-500 rounded-full flex-shrink-0 mt-1" />
                      )}
                    </div>
                  );
                })
              )}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

function StatCard({ label, value }: { label: string, value: number }) {
  return (
    <div className="text-center">
      <p className="text-3xl font-light text-gray-900 mb-1">{value.toLocaleString()}</p>
      <p className="text-[10px] text-gray-400 uppercase font-black tracking-[0.2em]">{label}</p>
    </div>
  );
}

function ProgressItem({ label, percent, color }: { label: string, percent: number, color: string }) {
  return (
    <div className="space-y-2">
      <div className="flex justify-between items-center text-[10px] font-bold">
        <span className="text-gray-400 uppercase tracking-widest">{label}</span>
        <span>{percent.toFixed(1)}%</span>
      </div>
      <div className="h-1.5 w-full bg-white/5 rounded-full overflow-hidden">
        <motion.div 
          initial={{ width: 0 }}
          animate={{ width: `${percent}%` }}
          transition={{ duration: 1, ease: "easeOut" }}
          className={cn("h-full", color)} 
        />
      </div>
    </div>
  );
}

function InstagramAccountImage({ src, className }: { src: string, className?: string }) {
  return (
    <img 
      src={src} 
      className={cn("object-cover shadow-lg border border-white", className)}
      referrerPolicy="no-referrer" 
    />
  );
}
