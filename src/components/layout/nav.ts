import {
  ArrowLeftRight, Bell, BookOpenText, Calculator, ChartLine, CircleDollarSign, Eye, FileBarChart, FolderInput, Goal,
  House, Landmark, LayoutGrid, PiggyBank, Settings, Smartphone, WalletCards,
} from 'lucide-react';

export const PRIMARY_NAV = [
  { to: '/', label: 'Início', icon: House, end: true },
  { to: '/carteira', label: 'Carteira', icon: WalletCards },
  { to: '/dividendos', label: 'Dividendos', icon: CircleDollarSign },
  { to: '/aportes', label: 'Aportes', icon: PiggyBank },
];

export const MORE_NAV = [
  { to: '/movimentacoes', label: 'Movimentações', icon: ArrowLeftRight, desc: 'Compras, vendas, aportes e eventos' },
  { to: '/renda-fixa', label: 'Renda fixa', icon: Landmark, desc: 'CDB, Tesouro, LCI/LCA e CDI' },
  { to: '/rentabilidade', label: 'Rentabilidade', icon: ChartLine, desc: 'TWR, XIRR e comparação com índices' },
  { to: '/watchlist', label: 'Watchlist', icon: Eye, desc: 'Ativos em observação e alertas' },
  { to: '/simulador', label: 'Simulador', icon: Calculator, desc: 'Projeções de patrimônio' },
  { to: '/metas', label: 'Metas financeiras', icon: Goal, desc: 'Objetivos e progresso' },
  { to: '/relatorios', label: 'Relatórios', icon: FileBarChart, desc: 'Mensal, anual, PDF, Excel e CSV' },
  { to: '/importar-exportar', label: 'Importação e exportação', icon: FolderInput, desc: 'Planilha, backup e restauração' },
  { to: '/notificacoes', label: 'Notificações', icon: Bell, desc: 'Alertas e avisos' },
  { to: '/configuracoes', label: 'Configurações', icon: Settings, desc: 'Conta, metas, categorias e privacidade' },
  { to: '/instalar', label: 'Instalar no iPhone', icon: Smartphone, desc: 'Adicionar à tela de início' },
  { to: '/ajuda', label: 'Como funciona', icon: BookOpenText, desc: 'Fontes de dados e metodologias' },
];

export const MORE_ICON = LayoutGrid;
