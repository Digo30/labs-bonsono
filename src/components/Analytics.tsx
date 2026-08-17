import React, { useState, useEffect, useMemo } from 'react';
import { 
  BarChart, 
  Bar, 
  XAxis, 
  YAxis, 
  CartesianGrid, 
  Tooltip, 
  Legend, 
  ResponsiveContainer, 
  LineChart, 
  Line,
  AreaChart,
  Area,
  PieChart,
  Pie,
  Cell,
  ComposedChart
} from 'recharts';
import { 
  TrendingUp, 
  Users, 
  Eye, 
  MousePointer2, 
  Calendar, 
  Download, 
  ChevronLeft,
  ChevronDown,
  Check,
  Filter,
  BarChart3,
  PieChart as PieChartIcon,
  Table as TableIcon,
  ArrowUpRight,
  ArrowDownRight,
  Loader2,
  AlertCircle,
  UserCircle,
  CheckCircle2,
  LayoutGrid
} from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { InstagramAccount, Metric, PostMetric } from '../types';
import { cn } from '../lib/utils';
import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';

interface AnalyticsProps {
  accounts: InstagramAccount[];
  onBack: () => void;
}

const COLORS = ['#0088FE', '#00C49F', '#FFBB28', '#FF8042', '#8884d8', '#82ca9d'];

export default function Analytics({ accounts, onBack }: AnalyticsProps) {
  const [selectedAccount, setSelectedAccount] = useState<InstagramAccount | null>(accounts[0] || null);
  const [dateRange, setDateRange] = useState<'7d' | '30d' | '90d' | 'custom'>('30d');
  const [customRange, setCustomRange] = useState<{ start: string; end: string }>({
    start: new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString().split('T')[0],
    end: new Date().toISOString().split('T')[0]
  });
  const [isLoading, setIsLoading] = useState(false);
  const [contentTab, setContentTab] = useState<'posts' | 'stories'>('posts');
  const [insights, setInsights] = useState<any>(null);
  const [posts, setPosts] = useState<PostMetric[]>([]);
  const [demographics, setDemographics] = useState<any>(null);
  const [error, setError] = useState<string | null>(null);
  const [isDropdownOpen, setIsDropdownOpen] = useState(false);
  const [showDebug, setShowDebug] = useState(false);

  const fetchAnalytics = async () => {
    if (!selectedAccount) return;
    
    setIsLoading(true);
    setError(null);
    
    // Debug logs requested by user
    const maskToken = (t: string) => {
      if (!t || t.length < 15) return '***';
      return `${t.substring(0, 8)}...${t.substring(t.length - 6)}`;
    };

    console.log("Conta selecionada:", selectedAccount.username);
    console.log("Page Name:", selectedAccount.name);
    console.log("Page ID usado:", selectedAccount.facebookPageId);
    console.log("IG User ID usado:", selectedAccount.instagramBusinessId);
    console.log("Token usado (mascarado):", maskToken(selectedAccount.accessToken));

    try {
      let since: number;
      let until: number;

      if (dateRange === 'custom') {
        since = Math.floor(new Date(customRange.start).getTime() / 1000);
        until = Math.floor(new Date(customRange.end).getTime() / 1000) + 86399; // End of day
      } else {
        until = Math.floor(Date.now() / 1000);
        const days = dateRange === '7d' ? 7 : dateRange === '30d' ? 30 : 90;
        since = until - (days * 24 * 60 * 60);
      }

      // Use pageAccessToken if available, fallback to accessToken
      const tokenToUse = selectedAccount.pageAccessToken || selectedAccount.accessToken;
      const pageNameEncoded = encodeURIComponent(selectedAccount.name || '');

      // Fetch Time Series Insights (Account level)
      const insightsResp = await fetch(`/api/insights?igId=${selectedAccount.instagramBusinessId}&accessToken=${tokenToUse}&since=${since}&until=${until}&pageName=${pageNameEncoded}`);
      const insightsData = await insightsResp.json();
      if (insightsData.error) throw new Error(insightsData.error);
      
      setInsights(insightsData);

      // Fetch Media Insights (Individual posts - All items)
      const postsResp = await fetch(`/api/insights/posts?igId=${selectedAccount.instagramBusinessId}&accessToken=${tokenToUse}&pageName=${pageNameEncoded}`);
      const postsData = await postsResp.json();
      if (postsData.error) throw new Error(postsData.error);
      
      console.log("Stories retornados da API:", postsData.posts?.filter((p: any) => p.is_story));
      setPosts(postsData.posts || []);

      // Fetch Demographics
      const demoResp = await fetch(`/api/insights/demographics?igId=${selectedAccount.instagramBusinessId}&accessToken=${tokenToUse}&pageName=${pageNameEncoded}`);
      const demoData = await demoResp.json();
      if (demoData.error) throw new Error(demoData.error);
      setDemographics(demoData.demographics);

    } catch (err: any) {
      console.error("Erro ao carregar análise:", err.message);
      setError(err.message);
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    // Limpar estados ao trocar de conta ou filtros
    setInsights(null);
    setPosts([]);
    setDemographics(null);
    setError(null);

    fetchAnalytics();
  }, [selectedAccount, dateRange, customRange.start, customRange.end]);

  const contentTypeReach = useMemo(() => {
    const data = {
      images: 0,
      videos: 0,
      total: 0
    };
    
    posts.forEach(post => {
      const reach = post.insights?.reach || 0;
      if (post.media_type === 'VIDEO') {
        data.videos += reach;
      } else {
        data.images += reach;
      }
      data.total += reach;
    });
    
    return data;
  }, [posts]);

  const filteredPostsByTab = useMemo(() => {
    return posts.filter(p => contentTab === 'stories' ? p.is_story : !p.is_story);
  }, [posts, contentTab]);

  const chartData = useMemo(() => {
    if (!insights?.daily) return [];
    
    const reachMetric = insights.daily.find((m: any) => m.name === 'reach');
    if (!reachMetric) return [];

    return reachMetric.values.map((item: any) => {
      const d = new Date(item.end_time);
      d.setDate(d.getDate() - 1);
      const dateStr = d.toISOString().split('T')[0];
      const history = insights?.followersHistory || [];
      const historyItem = history.find((h: any) => h.date === dateStr);
      
      const followersMetric = insights?.daily?.find((m: any) => m.name === 'follower_count');
      const metaNetChange = followersMetric?.values?.find((v: any) => v.end_time === item.end_time)?.value || 0;

      return {
        date: d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' }),
        alcance: item.value,
        seguidores: historyItem ? historyItem.followers_count : null,
        novos_seguidores: metaNetChange
      };
    }).filter((item: any) => item.alcance !== undefined);
  }, [insights]);

  const followerStats = useMemo(() => {
    const history = insights?.followersHistory || [];
    const current = insights?.details?.followers_count || 0;
    
    let variation = 0;
    let status = "Histórico começa hoje";
    
    if (history.length >= 2) {
      const first = history[0].followers_count;
      const last = history[history.length - 1].followers_count;
      variation = last - first;
      status = variation >= 0 ? 'Crescimento' : 'Queda';
    }

    return {
      current,
      variation,
      status,
      historyData: history.map((h: any) => ({
        date: new Date(h.date).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' }),
        count: h.followers_count
      }))
    };
  }, [insights]);

  const totalReach = useMemo(() => {
    if (!insights?.daily) return 0;
    const reachMetric = insights.daily.find((m: any) => m.name === 'reach');
    return reachMetric?.values?.reduce((acc: number, curr: any) => acc + (curr.value || 0), 0) || 0;
  }, [insights]);

  const totalInteractions = useMemo(() => {
    if (!insights?.totals) return 0;
    const metric = insights.totals.find((m: any) => m.name === 'total_interactions');
    return metric?.total_value?.value || 0;
  }, [insights]);

  const profileViews = useMemo(() => {
    if (!insights?.totals) return 0;
    const metric = insights.totals.find((m: any) => m.name === 'profile_views');
    return metric?.total_value?.value || 0;
  }, [insights]);

  const followsUnfollows = useMemo(() => {
    const metric = insights?.totals?.find((m: any) => m.name === 'follows_and_unfollows');
    return {
      follows: metric?.total_value?.value?.follow || 0,
      unfollows: metric?.total_value?.value?.unfollow || 0
    };
  }, [insights]);

  const followerBreakdown = useMemo(() => {
    const defaultData = {
      reach: { follower: 0, nonFollower: 0, total: 0 },
      views: { follower: 0, nonFollower: 0, total: 0 }
    };

    if (!insights?.breakdowns || !Array.isArray(insights.breakdowns)) return defaultData;

    insights.breakdowns.forEach((metric: any) => {
      const values = metric.values?.[0]?.value || [];
      if (Array.isArray(values)) {
        values.forEach((item: any) => {
          const type = item.dimension_values?.[0];
          const val = item.value || 0;
          
          if (metric.name === 'reach') {
            if (type === 'follower') defaultData.reach.follower += val;
            else if (type === 'non_follower') defaultData.reach.nonFollower += val;
            defaultData.reach.total += val;
          } else if (metric.name === 'views') {
            if (type === 'follower') defaultData.views.follower += val;
            else if (type === 'non_follower') defaultData.views.nonFollower += val;
            defaultData.views.total += val;
          }
        });
      }
    });

    return defaultData;
  }, [insights]);

  const demographicChartData = useMemo(() => {
    const citiesMap: Record<string, number> = {};
    const genderData = [
      { name: 'Masculino', value: 0 },
      { name: 'Feminino', value: 0 },
      { name: 'Não Binário', value: 0 }
    ];

    if (!demographics || !Array.isArray(demographics)) return { cities: [], genders: genderData };
    
    demographics.forEach((metric: any) => {
      const type = metric._breakdown;
      const values = metric.values?.[0]?.value || [];

      if (Array.isArray(values)) {
        values.forEach((item: any) => {
          const val = item.dimension_values?.[0];
          if (!val) return;

          if (type === 'city') {
            citiesMap[val] = (citiesMap[val] || 0) + item.value;
          } else if (type === 'gender') {
            if (val.startsWith('M')) genderData[0].value += item.value;
            else if (val.startsWith('F')) genderData[1].value += item.value;
            else if (val.startsWith('U')) genderData[2].value += item.value;
          }
        });
      }
    });

    const sortedCities = Object.entries(citiesMap)
      .sort(([, a], [, b]) => b - a)
      .slice(0, 5)
      .map(([name, value]) => ({ name, value }));

    return { cities: sortedCities, genders: genderData };
  }, [demographics]);

  const exportToPDF = () => {
    if (!selectedAccount || !insights) return;
    
    const doc = new jsPDF();
    const title = `Relatório de Insights - ${selectedAccount.name} (@${selectedAccount.username})`;
    
    doc.setFontSize(18);
    doc.setTextColor(0, 27, 61);
    doc.text(title, 14, 20);
    
    doc.setFontSize(10);
    doc.setTextColor(100);
    doc.text(`Gerado em: ${new Date().toLocaleString('pt-BR')}`, 14, 28);
    
    let periodText = '';
    if (dateRange === 'custom') {
      periodText = `Período: ${new Date(customRange.start).toLocaleDateString('pt-BR')} até ${new Date(customRange.end).toLocaleDateString('pt-BR')}`;
    } else {
      periodText = `Período: Últimos ${dateRange === '7d' ? '7' : dateRange === '30d' ? '30' : '90'} dias`;
    }
    doc.text(periodText, 14, 33);

    // Summary Stats
    doc.setFontSize(14);
    doc.setTextColor(0);
    doc.text('Resumo Geral', 14, 45);
    
    const summaryData = [
      ['Métrica', 'Total'],
      ['Alcance Total', totalReach.toLocaleString()],
      ['Visualizações Totais', (insights?.totals?.find((m: any) => m.name === 'views')?.total_value?.value || 0).toLocaleString()],
      ['Visitas ao Perfil', profileViews.toLocaleString()],
      ['Seguidores', insights?.details?.followers_count?.toLocaleString() || 'N/A']
    ];

    autoTable(doc, {
      startY: 50,
      head: [summaryData[0]],
      body: summaryData.slice(1),
      theme: 'striped',
      headStyles: { fillColor: [0, 27, 61] }
    });

    // Top Posts
    const finalYSummary = (doc as any).lastAutoTable.finalY;
    doc.text('Top Postagens', 14, finalYSummary + 15);
    
    const postRows = posts.map(post => [
      post.timestamp ? new Date(post.timestamp).toLocaleDateString('pt-BR') : 'N/A',
      post.caption?.substring(0, 50) + '...' || 'Sem legenda',
      post.media_type === 'VIDEO' ? 'Reel' : 'Post',
      (post.insights?.reach || 0).toLocaleString(),
      (post.insights?.total_interactions || 0).toLocaleString()
    ]);

    autoTable(doc, {
      startY: finalYSummary + 20,
      head: [['Data', 'Legenda', 'Tipo', 'Alc.', 'Eng.']],
      body: postRows,
      theme: 'striped',
      headStyles: { fillColor: [0, 27, 61] }
    });

    doc.save(`Relatorio_${selectedAccount.username}_${dateRange}.pdf`);
  };

  const exportToCSV = () => {
    if (!chartData.length) return;
    
    let csvContent = "data:text/csv;charset=utf-8,";
    csvContent += "Data,Alcance,Novos Seguidores\n";
    
    chartData.forEach((row: any) => {
      csvContent += `${row.date},${row.alcance},${row.seguidores}\n`;
    });
    
    const encodedUri = encodeURI(csvContent);
    const link = document.createElement("a");
    link.setAttribute("href", encodedUri);
    link.setAttribute("download", `analytics_${selectedAccount?.username || 'export'}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  return (
    <div className="flex flex-col h-full bg-[#f8fafc]">
      {/* Header */}
      <div className="bg-white border-b border-gray-200 px-6 py-4 flex items-center justify-between sticky top-0 z-20">
        <div className="flex items-center gap-4">
          <button 
            onClick={onBack}
            className="p-2 hover:bg-gray-100 rounded-full transition-colors"
          >
            <ChevronLeft size={20} className="text-gray-600" />
          </button>
          <div className="h-6 w-px bg-gray-200" />
          <div>
            <h1 className="text-xl font-bold text-gray-900 flex items-center gap-2">
              <BarChart3 className="text-blue-600" size={24} />
              Bonsono Analytics
            </h1>
            <p className="text-xs text-gray-500 font-medium">Dashboard de Performance Social</p>
          </div>
        </div>

        {accounts.length > 0 && selectedAccount && (
          <div className="flex items-center gap-3">
            {/* Account Selector */}
            <div className="relative">
              <button 
                onClick={() => setIsDropdownOpen(!isDropdownOpen)}
                className="flex items-center gap-3 bg-white px-4 py-2.5 rounded-xl border border-gray-200 shadow-sm hover:shadow-md transition-all min-w-48 justify-between group"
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

            <div className="flex bg-gray-100 p-1 rounded-xl">
              {(['7d', '30d', '90d', 'custom'] as const).map((range) => (
                <button
                  key={range}
                  onClick={() => setDateRange(range)}
                  className={cn(
                    "px-4 py-1.5 rounded-lg text-xs font-bold transition-all",
                    dateRange === range 
                      ? "bg-white text-gray-900 shadow-sm" 
                      : "text-gray-500 hover:text-gray-700"
                  )}
                >
                  {range === '7d' ? '7 Dias' : range === '30d' ? '30 Dias' : range === '90d' ? '90 Dias' : 'Personalizado'}
                </button>
              ))}
            </div>

            {dateRange === 'custom' && (
              <div className="flex items-center gap-2 bg-gray-50 px-3 py-1.5 border border-gray-200 rounded-xl animate-in fade-in slide-in-from-top-1">
                <input 
                  type="date" 
                  value={customRange.start || ''}
                  onChange={(e) => setCustomRange(prev => ({ ...prev, start: e.target.value }))}
                  className="bg-transparent border-none text-xs font-bold focus:ring-0 cursor-pointer text-gray-700"
                />
                <span className="text-gray-400 text-[10px] font-bold uppercase">até</span>
                <input 
                  type="date" 
                  value={customRange.end || ''}
                  onChange={(e) => setCustomRange(prev => ({ ...prev, end: e.target.value }))}
                  className="bg-transparent border-none text-xs font-bold focus:ring-0 cursor-pointer text-gray-700"
                />
              </div>
            )}

            <button 
              onClick={exportToPDF}
              disabled={!insights}
              className="flex items-center gap-2 px-4 py-2.5 bg-black text-white rounded-xl text-xs font-bold hover:bg-gray-800 transition-all shadow-lg shadow-black/10 disabled:opacity-50"
            >
              <Download size={16} />
              PDF
            </button>
            
            <button 
              onClick={exportToCSV}
              disabled={!insights}
              className="flex items-center gap-2 px-4 py-2.5 bg-white border border-gray-200 text-gray-700 rounded-xl text-xs font-bold hover:bg-gray-50 transition-all disabled:opacity-50"
            >
              <TableIcon size={16} />
              CSV
            </button>
          </div>
        )}
      </div>

      <div className="flex-1 overflow-y-auto p-6">
        {accounts.length === 0 ? (
          <div className="h-full flex flex-col items-center justify-center gap-4 text-gray-400">
            <UserCircle size={48} className="opacity-20" />
            <div className="text-center">
              <p className="text-lg font-bold text-gray-900">Nenhuma conta conectada</p>
              <p className="text-sm max-w-sm mt-1">Conecte uma conta do Instagram nas configurações para ver os relatórios de performance.</p>
            </div>
            <button 
              onClick={onBack}
              className="mt-4 px-6 py-2 bg-black text-white rounded-xl font-bold text-sm hover:bg-gray-800 transition-all"
            >
              Voltar ao Dashboard
            </button>
          </div>
        ) : isLoading ? (
          <div className="h-full flex flex-col items-center justify-center gap-4 text-gray-400">
            <Loader2 className="animate-spin text-black" size={48} />
            <p className="text-sm font-bold uppercase tracking-widest">Carregando métricas...</p>
          </div>
        ) : error ? (
          <div className="h-full flex flex-col items-center justify-center gap-4 text-gray-500">
            <div className="p-4 bg-red-50 rounded-full">
              <AlertCircle className="text-red-500" size={48} />
            </div>
            <div className="text-center px-6">
              <p className="text-lg font-bold text-gray-900">Erro ao carregar dados</p>
              <p className="text-sm max-w-md mt-1 mb-4">{error}</p>
            </div>
            <button 
              onClick={fetchAnalytics}
              className="px-6 py-2 bg-black text-white rounded-xl font-bold text-sm hover:bg-gray-800 transition-all"
            >
              Tentar Novamente
            </button>
          </div>
        ) : (
          <div className="max-w-7xl mx-auto space-y-8 pb-12">
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
              {/* Reach Stats Card */}
              <div className="lg:col-span-1 bg-[#121212] rounded-[40px] p-8 shadow-2xl text-white relative overflow-hidden flex flex-col items-center">
                <div className="w-full flex justify-between items-center mb-10">
                  <ChevronLeft size={24} className="cursor-pointer" onClick={onBack} />
                  <h2 className="text-lg font-bold">Alcance</h2>
                  <AlertCircle size={24} className="opacity-50" />
                </div>
                
                <div className="relative w-64 h-64 flex items-center justify-center mb-8">
                  <svg className="w-full h-full -rotate-90">
                    <circle
                      cx="128"
                      cy="128"
                      r="110"
                      stroke="currentColor"
                      strokeWidth="12"
                      fill="transparent"
                      className="text-gray-800"
                    />
                    <motion.circle
                      cx="128"
                      cy="128"
                      r="110"
                      stroke="url(#instaGradient)"
                      strokeWidth="12"
                      fill="transparent"
                      strokeDasharray={2 * Math.PI * 110}
                      initial={{ strokeDashoffset: 2 * Math.PI * 110 }}
                      animate={{ strokeDashoffset: (2 * Math.PI * 110) * (1 - (totalReach > 0 ? 0.7 : 0)) }}
                      transition={{ duration: 1.5, ease: "easeOut" }}
                      strokeLinecap="round"
                    />
                    <defs>
                      <linearGradient id="instaGradient" x1="0%" y1="0%" x2="100%" y2="100%">
                        <stop offset="0%" stopColor="#f09433" />
                        <stop offset="25%" stopColor="#e6683c" />
                        <stop offset="50%" stopColor="#dc2743" />
                        <stop offset="75%" stopColor="#cc2366" />
                        <stop offset="100%" stopColor="#bc1888" />
                      </linearGradient>
                    </defs>
                  </svg>
                  
                  <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
                    <span className="text-xs font-bold text-gray-400 uppercase tracking-widest mb-1">Alcance Total</span>
                    <span className="text-5xl font-black tracking-tighter">
                      {totalReach.toLocaleString()}
                    </span>
                    <span className="text-[10px] font-bold text-gray-400 mt-2">
                       Tráfego do Período
                    </span>
                  </div>
                </div>

                <div className="w-full space-y-6">
                  <div className="flex justify-between items-center border-b border-white/10 pb-4">
                    <div className="flex items-center gap-2">
                      <div className="w-2 h-2 rounded-full bg-[#cc2366]" />
                      <span className="text-sm font-bold text-gray-300">Seguidores</span>
                    </div>
                    <span className="text-sm font-black">{(followerBreakdown.reach.total > 0 ? (followerBreakdown.reach.follower / followerBreakdown.reach.total * 100).toFixed(1) : 0)}%</span>
                  </div>
                  <div className="flex justify-between items-center border-b border-white/10 pb-4">
                    <div className="flex items-center gap-2">
                      <div className="w-2 h-2 rounded-full bg-[#3b82f6]" />
                      <span className="text-sm font-bold text-gray-300">Não seguidores</span>
                    </div>
                    <span className="text-sm font-black">{(followerBreakdown.reach.total > 0 ? (followerBreakdown.reach.nonFollower / followerBreakdown.reach.total * 100).toFixed(1) : 0)}%</span>
                  </div>

                  <div className="pt-4">
                    <div className="flex justify-between items-center mb-6">
                      <h3 className="text-sm font-bold">Resumo por Seguidores</h3>
                    </div>
                    <div className="space-y-6">
                      <BreakdownBar 
                        label="Alcance Seguidores" 
                        value={followerBreakdown.reach.follower} 
                        total={followerBreakdown.reach.total}
                        color="bg-gradient-to-r from-purple-600 to-pink-500"
                      />
                      <BreakdownBar 
                        label="Alcance Não Seguidores" 
                        value={followerBreakdown.reach.nonFollower} 
                        total={followerBreakdown.reach.total}
                        color="bg-gradient-to-r from-blue-600 to-blue-400"
                      />
                    </div>
                  </div>
                </div>
              </div>

              {/* Performance Section */}
              <div className="lg:col-span-2 space-y-8">
                <div className="bg-white rounded-[32px] border border-gray-100 shadow-sm overflow-hidden">
                  <div className="px-8 py-6 border-b border-gray-50 flex items-center justify-between">
                    <div>
                      <div className="flex items-center gap-2 mb-1">
                        <div className="w-5 h-5 bg-gradient-to-tr from-[#f09433] via-[#dc2743] to-[#bc1888] rounded-md flex items-center justify-center">
                          <TrendingUp size={12} className="text-white" />
                        </div>
                        <h2 className="text-base font-bold text-gray-900">Desempenho Profissional</h2>
                      </div>
                      <p className="text-xs text-gray-500 font-medium italic">
                        Métricas consolidadas do período selecionado
                      </p>
                    </div>
                  </div>

                  <div className="p-8">
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-x-12 gap-y-10">
                      <PerformanceCard 
                        title="Visualizações" 
                        value={insights?.totals?.find((m: any) => m.name === 'views')?.total_value?.value || 0} 
                        unit="Views"
                        subStats={[
                          { label: 'Visitas ao Perfil', value: profileViews }
                        ]}
                      />
                      <PerformanceCard 
                        title="Seguidores" 
                        value={followerStats.current} 
                        unit="Total Atual"
                        subStats={[
                          { label: 'Seguindo', value: insights?.details?.follows_count || 0 },
                          { label: 'Mídias', value: insights?.details?.media_count || 0 }
                        ]}
                      />
                      <PerformanceCard 
                        title="Novos Seguidores" 
                        value={followerStats.variation} 
                        unit={followerStats.variation >= 0 ? "Crescimento Líquido" : "Saldo no Período"}
                        subStats={[
                          { 
                            label: 'Ganhos (Meta API)', 
                            value: followsUnfollows.follows
                          },
                          {
                            label: 'Unfollows (Meta API)',
                            value: followsUnfollows.unfollows
                          },
                          {
                            label: 'Saldo Total',
                            value: followerStats.variation,
                            isVariation: true,
                            positive: followerStats.variation >= 0
                          }
                        ]}
                      />
                      <PerformanceCard 
                        title="Alcance" 
                        value={totalReach} 
                        unit="Account reach"
                        subStats={[
                          { label: 'Alcance de Posts', value: contentTypeReach.images },
                          { label: 'Alcance de Reels', value: contentTypeReach.videos }
                        ]}
                      />
                      <PerformanceCard 
                        title="Interações" 
                        value={totalInteractions} 
                        unit="Content interactions"
                      />
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
                  {/* Main Performance Chart */}
                  <div className="lg:col-span-2 bg-white rounded-3xl border border-gray-100 shadow-sm overflow-hidden">
                    <div className="px-6 py-5 border-b border-gray-50 flex items-center justify-between">
                      <div>
                        <h2 className="text-sm font-bold text-gray-900">Evolução Diária</h2>
                        <p className="text-[10px] font-medium text-gray-400 mt-0.5 uppercase tracking-wider">Alcance e Novos Seguidores</p>
                      </div>
                      <div className="flex items-center gap-4 text-[10px] font-bold uppercase tracking-wider">
                        <div className="flex items-center gap-1.5">
                          <div className="w-2.5 h-2.5 rounded-full bg-blue-500" />
                          <span className="text-gray-500">Alcance</span>
                        </div>
                        <div className="flex items-center gap-1.5">
                          <div className="w-2.5 h-2.5 rounded-full bg-indigo-200" />
                          <span className="text-gray-500">Novos Seguidores</span>
                        </div>
                      </div>
                    </div>
                    <div className="h-[300px] w-full p-6">
                      <ResponsiveContainer width="100%" height="100%">
                        <ComposedChart data={chartData}>
                          <defs>
                            <linearGradient id="colorAlcance" x1="0" y1="0" x2="0" y2="1">
                              <stop offset="5%" stopColor="#3b82f6" stopOpacity={0.1}/>
                              <stop offset="95%" stopColor="#3b82f6" stopOpacity={0}/>
                            </linearGradient>
                          </defs>
                          <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#f1f5f9" />
                          <XAxis 
                            dataKey="date" 
                            axisLine={false} 
                            tickLine={false} 
                            tick={{fontSize: 10, fill: '#94a3b8', fontWeight: 600}}
                            dy={10}
                          />
                          <YAxis 
                            axisLine={false} 
                            tickLine={false} 
                            tick={{fontSize: 10, fill: '#94a3b8', fontWeight: 600}}
                          />
                          <Tooltip 
                            contentStyle={{borderRadius: '16px', border: 'none', boxShadow: '0 10px 15px -3px rgb(0 0 0 / 0.1)', fontSize: '12px'}}
                          />
                          <Area 
                            type="monotone" 
                            dataKey="alcance" 
                            stroke="#3b82f6" 
                            strokeWidth={3}
                            fillOpacity={1} 
                            fill="url(#colorAlcance)" 
                          />
                          <Line 
                            type="monotone" 
                            dataKey="seguidores" 
                            stroke="#818cf8" 
                            strokeWidth={3}
                            dot={{ r: 4, fill: '#818cf8', strokeWidth: 2, stroke: '#fff' }}
                            activeDot={{ r: 6, strokeWidth: 0 }}
                            connectNulls
                          />
                        </ComposedChart>
                      </ResponsiveContainer>
                    </div>
                  </div>

                  {/* Demographics Card */}
                  <div className="bg-white rounded-3xl border border-gray-100 shadow-sm overflow-hidden flex flex-col">
                    <div className="px-6 py-5 border-b border-gray-50">
                      <h2 className="text-sm font-bold text-gray-900">Público por Cidade</h2>
                    </div>
                    <div className="flex-1 p-6 flex flex-col justify-between">
                      <div className="space-y-4">
                        {demographicChartData.cities.map((city: any, idx: number) => (
                          <div key={idx} className="space-y-1.5">
                            <div className="flex justify-between text-[11px] font-bold">
                              <span className="text-gray-700">{city.name}</span>
                              <span className="text-gray-900">{city.value.toLocaleString()}</span>
                            </div>
                            <div className="h-1.5 w-full bg-gray-50 rounded-full overflow-hidden">
                              <motion.div 
                                initial={{ width: 0 }}
                                animate={{ width: `${demographicChartData.cities[0]?.value ? (city.value / demographicChartData.cities[0].value) * 100 : 0}%` }}
                                transition={{ duration: 1, ease: "easeOut" }}
                                className="h-full bg-blue-500 rounded-full"
                              />
                            </div>
                          </div>
                        ))}
                      </div>
                      
                      <div className="mt-8">
                        <div className="grid grid-cols-3 gap-2">
                          {demographicChartData.genders.map((g: any, idx: number) => (
                            <div key={idx} className="bg-gray-50 p-2 rounded-xl text-center">
                              <p className="text-[8px] font-bold text-gray-400 uppercase truncate">{g.name}</p>
                              <p className="text-[10px] font-black text-gray-900">
                                {Math.round((g.value / (demographicChartData.genders.reduce((a: any, b: any) => a + b.value, 0) || 1)) * 100)}%
                              </p>
                            </div>
                          ))}
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </div>

            {/* Debug & Diagnosis */}
            <div className="pt-4">
              <div className="flex justify-center mb-8">
                <button 
                  onClick={() => setShowDebug(!showDebug)}
                  className="flex items-center gap-2 text-[10px] font-bold text-gray-400 uppercase tracking-widest hover:text-gray-900 transition-colors"
                >
                  {showDebug ? 'Ocultar Diagnóstico' : 'Ver Diagnóstico de API'}
                  <ChevronDown size={14} className={cn("transition-transform", showDebug && "rotate-180")} />
                </button>
              </div>

              <AnimatePresence>
                {showDebug && insights?.debug && (
                  <motion.div
                    initial={{ height: 0, opacity: 0 }}
                    animate={{ height: 'auto', opacity: 1 }}
                    exit={{ height: 0, opacity: 0 }}
                    className="overflow-hidden bg-gray-900 rounded-[32px] p-8 text-xs font-mono text-gray-300 shadow-2xl mb-8"
                  >
                    <div className="flex items-center justify-between mb-6">
                      <h3 className="text-sm font-bold text-white uppercase tracking-widest">Diagnóstico da API (Graph v25.0)</h3>
                      <div className="flex items-center gap-2">
                         <div className="w-2 h-2 rounded-full bg-green-500 animate-pulse" />
                         <span className="text-[10px] text-green-400 font-bold uppercase tracking-tight">Status: Operacional</span>
                      </div>
                    </div>
                    
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
                      <div className="space-y-4">
                        <DebugItem label="IG User ID" value={insights.debug.igId} />
                        <DebugItem label="API Version" value={insights.debug.apiVersion} />
                        <DebugItem label="Page ID" value={selectedAccount?.facebookPageId} />
                        <DebugItem label="Access Token" value="******** (Long-Lived)" />
                      </div>
                      <div className="space-y-4">
                        <DebugItem label="Insights Endpoint" value={insights.debug.dailyUrl} />
                        <DebugItem label="Profile Endpoint" value={insights.debug.detailsUrl} />
                      </div>
                    </div>

                    <div className="mt-8 space-y-6">
                      <div>
                        <p className="text-[10px] font-bold text-blue-400 uppercase mb-2">Resposta Perfil (followers_count)</p>
                        <pre className="p-4 bg-black/50 rounded-xl overflow-x-auto whitespace-pre-wrap max-h-48 text-[10px]">
                          {JSON.stringify(insights.debug.detailsRaw, null, 2)}
                        </pre>
                      </div>
                      <div>
                        <p className="text-[10px] font-bold text-purple-400 uppercase mb-2">Resposta Insights (follower_count)</p>
                        <pre className="p-4 bg-black/50 rounded-xl overflow-x-auto whitespace-pre-wrap max-h-48 text-[10px]">
                          {JSON.stringify(insights.debug.dailyRaw, null, 2)}
                        </pre>
                      </div>
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>

            {/* Content Analysis Tabs */}
            <div className="bg-white rounded-3xl border border-gray-100 shadow-sm overflow-hidden">
              <div className="px-6 py-5 border-b border-gray-50 flex flex-col md:flex-row md:items-center justify-between gap-4">
                <div>
                  <h2 className="text-sm font-bold text-gray-900">Análise de Conteúdo</h2>
                  <p className="text-[10px] text-gray-500 font-medium">Insights individuais por publicação</p>
                </div>
                
                <div className="flex bg-gray-100 p-1 rounded-xl w-fit">
                  <button
                    onClick={() => setContentTab('posts')}
                    className={cn(
                      "px-4 py-1.5 rounded-lg text-[10px] font-bold transition-all uppercase tracking-wider",
                      contentTab === 'posts' 
                        ? "bg-white text-gray-900 shadow-sm" 
                        : "text-gray-500 hover:text-gray-700"
                    )}
                  >
                    Feed & Reels
                  </button>
                  <button
                    onClick={() => setContentTab('stories')}
                    className={cn(
                      "px-4 py-1.5 rounded-lg text-[10px] font-bold transition-all uppercase tracking-wider",
                      contentTab === 'stories' 
                        ? "bg-white text-gray-900 shadow-sm" 
                        : "text-gray-500 hover:text-gray-700"
                    )}
                  >
                    Stories
                  </button>
                  <button
                    onClick={() => setContentTab('followers')}
                    className={cn(
                      "px-4 py-1.5 rounded-lg text-[10px] font-bold transition-all uppercase tracking-wider",
                      contentTab === 'followers' 
                        ? "bg-white text-gray-900 shadow-sm" 
                        : "text-gray-500 hover:text-gray-700"
                    )}
                  >
                    Seguidores
                  </button>
                </div>
              </div>
              <div className="overflow-x-auto">
                {contentTab === 'followers' ? (
                  <table className="w-full text-left">
                    <thead>
                      <tr className="bg-gray-50/50">
                        <th className="px-6 py-4 text-[10px] font-bold text-gray-400 uppercase tracking-widest">Data</th>
                        <th className="px-6 py-4 text-[10px] font-bold text-gray-400 uppercase tracking-widest">Total de Seguidores</th>
                        <th className="px-6 py-4 text-[10px] font-bold text-gray-400 uppercase tracking-widest text-right">Novos Seguidores (Saldo)</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-50">
                      {(insights?.followersHistory || []).slice().reverse().map((item: any, idx: number, arr: any[]) => {
                        const prevItem = arr[idx + 1];
                        const change = prevItem ? item.followers_count - prevItem.followers_count : 0;
                        return (
                          <tr key={idx} className="hover:bg-gray-50/50 transition-colors">
                            <td className="px-6 py-4 text-xs font-medium text-gray-900">
                              {new Date(item.date).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric' })}
                            </td>
                            <td className="px-6 py-4 text-xs font-bold text-gray-900">
                              {item.followers_count.toLocaleString()}
                            </td>
                            <td className="px-6 py-4 text-right">
                              <span className={cn(
                                "text-xs font-bold",
                                change > 0 ? "text-green-600" : change < 0 ? "text-red-500" : "text-gray-400"
                              )}>
                                {change > 0 ? `+${change}` : change === 0 ? '-' : change}
                              </span>
                            </td>
                          </tr>
                        );
                      })}
                      {(insights?.followersHistory || []).length === 0 && (
                        <tr>
                          <td colSpan={3} className="px-6 py-12 text-center text-gray-400">
                            <Users size={32} className="mx-auto mb-3 opacity-20" />
                            <p className="text-xs font-bold uppercase tracking-widest">Ainda não há histórico de seguidores registrado</p>
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                ) : (
                  <table className="w-full text-left">
                  <thead>
                    <tr className="bg-gray-50/50">
                      <th className="px-6 py-4 text-[10px] font-bold text-gray-400 uppercase tracking-widest">Mídia</th>
                      <th className="px-6 py-4 text-[10px] font-bold text-gray-400 uppercase tracking-widest">Tipo</th>
                      <th className="px-6 py-4 text-[10px] font-bold text-gray-400 uppercase tracking-widest text-right">Alcance</th>
                      <th className="px-6 py-4 text-[10px] font-bold text-gray-400 uppercase tracking-widest text-right">Interações</th>
                      <th className="px-6 py-4 text-[10px] font-bold text-gray-400 uppercase tracking-widest text-right">Detalhamento</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-50">
                    {filteredPostsByTab.length === 0 ? (
                      <tr>
                        <td colSpan={5} className="px-6 py-12 text-center text-gray-400">
                          <LayoutGrid size={32} className="mx-auto mb-3 opacity-20" />
                          <p className="text-xs font-bold uppercase tracking-widest">Nenhum conteúdo encontrado</p>
                        </td>
                      </tr>
                    ) : (
                      filteredPostsByTab.map((post) => {
                        const ins = post.insights || {};
                        const hasInsights = post.has_insights;
                        
                        return (
                          <tr key={post.id} className="hover:bg-gray-50/50 transition-colors group">
                            <td className="px-6 py-4">
                              <div className="flex items-center gap-3">
                                <div className="w-10 h-10 rounded-lg border border-gray-100 overflow-hidden bg-gray-50 flex-shrink-0">
                                  {post.thumbnail_url || post.media_url ? (
                                    <img src={post.thumbnail_url || post.media_url} className="w-full h-full object-cover" referrerPolicy="no-referrer" />
                                  ) : (
                                    <div className="w-full h-full flex items-center justify-center">
                                      <TrendingUp size={14} className="text-gray-300" />
                                    </div>
                                  )}
                                </div>
                                <div className="min-w-0">
                                  <p className="text-xs font-medium text-gray-900 line-clamp-1 max-w-[200px]">{post.caption || 'Sem legenda'}</p>
                                  <p className="text-[9px] text-gray-400 mt-1">{new Date(post.timestamp).toLocaleDateString('pt-BR')}</p>
                                </div>
                              </div>
                            </td>
                            <td className="px-6 py-4">
                              <span className={cn(
                                "text-[10px] font-bold px-2 py-1 rounded-md uppercase tracking-wider",
                                post.is_story ? "bg-amber-50 text-amber-600" :
                                post.media_type === 'VIDEO' ? "bg-purple-50 text-purple-600" : 
                                "bg-blue-50 text-blue-600"
                              )}>
                                {post.is_story ? 'Story' : post.media_type === 'VIDEO' ? 'Reel' : post.media_type === 'CAROUSEL_ALBUM' ? 'Carrossel' : 'Imagem'}
                              </span>
                            </td>
                            <td className="px-6 py-4 text-right">
                              <span className="text-xs font-bold text-gray-900">
                                {hasInsights ? (ins.reach || 0).toLocaleString() : '-'}
                              </span>
                            </td>
                            <td className="px-6 py-4 text-right">
                              <span className="text-xs font-bold text-gray-900">
                                {hasInsights ? (ins.total_interactions || 0).toLocaleString() : '-'}
                              </span>
                            </td>
                            <td className="px-6 py-4 text-right">
                              <div className="text-[10px] font-medium text-gray-500">
                                {!hasInsights ? (
                                  <span className="text-gray-400 italic">
                                    {post.insight_error ? `Erro ao buscar insights: ${post.insight_error}` : 'Insights indisponíveis para este story'}
                                  </span>
                                ) : post.is_story ? (
                                  <>
                                    <span title="Visualizações">{ins.views || 0} visual.</span> / <span title="Respostas">{ins.replies || 0} res.</span> / <span title="Compartilhamentos">{ins.shares || 0} comp.</span>
                                  </>
                                ) : (
                                  <>
                                    <span title="Curtidas">{ins.likes || 0}</span> / <span title="Comentários">{ins.comments || 0}</span> / <span title="Compartilhamentos">{ins.shares || 0}</span> / <span title="Salvos">{ins.saved || 0}</span>
                                  </>
                                )}
                              </div>
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              )}
            </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

function DebugItem({ label, value }: { label: string, value: any }) {
  return (
    <div className="flex flex-col gap-1">
      <span className="text-[10px] text-gray-500 font-bold uppercase tracking-wider">{label}</span>
      <span className="break-all text-blue-300">{String(value)}</span>
    </div>
  );
}

function BreakdownBar({ label, value, total, color }: any) {
  const percentage = total > 0 ? (value / total) * 100 : 0;
  return (
    <div className="space-y-2">
      <div className="flex justify-between items-center text-xs font-bold">
        <span className="text-gray-400">{label}</span>
        <span>{percentage.toFixed(1)}%</span>
      </div>
      <div className="h-1.5 w-full bg-white/5 rounded-full overflow-hidden">
        <motion.div 
          initial={{ width: 0 }}
          animate={{ width: `${percentage}%` }}
          transition={{ duration: 1, delay: 0.2 }}
          className={cn("h-full rounded-full", color)}
        />
      </div>
    </div>
  );
}

function PerformanceCard({ title, value, unit, followerData, subStats }: any) {
  const formatNum = (num: number | string | null | undefined) => {
    if (num === null || num === undefined) return 'N/A';
    const n = typeof num === 'string' ? parseFloat(num) : num;
    if (isNaN(n)) return num;
    const absN = Math.abs(n);
    let formatted = n.toLocaleString();
    if (absN >= 1000000) formatted = (n / 1000000).toFixed(1) + 'M';
    else if (absN >= 1000) formatted = (n / 1000).toFixed(1) + 'K';
    
    return n > 0 && title === 'Novos Seguidores' ? `+${formatted}` : formatted;
  };

  const followerPct = followerData?.total > 0 ? (followerData.follower / followerData.total) * 100 : 0;
  const nonFollowerPct = followerData?.total > 0 ? (followerData.nonFollower / followerData.total) * 100 : 0;

  return (
    <div className="group cursor-default">
      <div className="flex items-start justify-between mb-2">
        <div>
          <h3 className="text-base font-bold text-gray-900 mb-1 group-hover:text-blue-600 transition-colors">{title}</h3>
          <p className="text-[10px] font-bold text-gray-400 uppercase tracking-widest flex items-center gap-1.5">
            {unit}
            <AlertCircle size={10} className="text-gray-300" />
          </p>
        </div>
        <ArrowUpRight size={18} className="text-gray-300 group-hover:text-gray-900 transition-all opacity-0 group-hover:opacity-100" />
      </div>

      <div className="flex items-baseline gap-2 mb-4">
        <span className="text-3xl font-black text-gray-900 tracking-tighter">
          {formatNum(value)}
        </span>
      </div>

      {followerData ? (
        <div className="space-y-3">
          <div className="space-y-1.5">
            <div className="flex justify-between items-end text-[10px] font-bold leading-none mb-1">
              <span className="text-gray-400">Seguidores: {formatNum(followerData.follower)}</span>
              <span className="text-green-600">{followerPct.toFixed(1)}%</span>
            </div>
            <div className="flex justify-between items-end text-[10px] font-bold leading-none">
              <span className="text-gray-400">Não seguidores: {formatNum(followerData.nonFollower)}</span>
              <span className="text-green-600">{nonFollowerPct.toFixed(1)}%</span>
            </div>
          </div>
          
          <div className="h-1.5 w-full bg-gray-100 rounded-full flex overflow-hidden">
            <motion.div 
              initial={{ width: 0 }}
              animate={{ width: `${followerPct}%` }}
              className="h-full bg-blue-600"
            />
            <motion.div 
              initial={{ width: 0 }}
              animate={{ width: `${nonFollowerPct}%` }}
              className="h-full bg-teal-500"
            />
          </div>
        </div>
      ) : subStats ? (
        <div className="space-y-3 pt-1">
          {subStats.map((stat: any, idx: number) => (
            <div key={idx} className="flex justify-between items-center text-[10px] font-bold">
              <span className="text-gray-400">{stat.label}</span>
              <span className={cn(
                "text-gray-900",
                stat.isVariation && stat.positive && "text-green-600",
                stat.isVariation && !stat.positive && stat.value !== '0' && "text-red-600"
              )}>
                {typeof stat.value === 'number' ? formatNum(stat.value) : stat.value}
              </span>
            </div>
          ))}
        </div>
      ) : (
        <div className="h-[2px] w-full bg-gray-100 mt-4 rounded-full" />
      )}
    </div>
  );
}
