import { Card, CardBody, CardHeader } from '@/components/ui/card';
import { PageHeader } from '@/components/common';

const SECTIONS: { title: string; items: [string, string][] }[] = [
  { title: 'Fontes de dados', items: [
    ['Ações, FIIs, FIAGROs, ETFs, BDRs, Ibovespa e IFIX', 'brapi.dev. No plano gratuito: 15.000 requisições/mês, 1 ativo por requisição, dados atualizados a cada 30 minutos e histórico de 3 meses. Sem token, só PETR4, VALE3, ITUB4 e MGLU3 respondem.'],
    ['Criptomoedas', 'CoinGecko, cotação em BRL, identificando cada moeda pelo id único (ex.: “shiba-inu”, “measurable-data-token”) para evitar confusão entre símbolos iguais.'],
    ['CDI, Selic, IPCA, dólar e euro', 'Banco Central do Brasil — SGS (séries 12, 11, 432, 4389, 433, 1 e 21619).'],
    ['Tesouro Direto', 'Tesouro Transparente (dados abertos). A base é publicada com alguns dias de atraso; a data-base é sempre exibida.'],
    ['Internacionais', 'Finnhub (requer chave gratuita) e conversão em reais pela PTAX do Banco Central.'],
  ] },
  { title: 'Atualização das cotações', items: [
    ['Onde acontece', 'No servidor (Supabase Cron + Edge Functions), mesmo com o app fechado. O app só lê o cache compartilhado.'],
    ['Frequência', 'Ações/FIIs a cada 30 min no pregão (ajustada automaticamente ao limite mensal), criptomoedas a cada 5 min, indicadores e Tesouro 2× ao dia, histórico patrimonial diário.'],
    ['Falhas', 'A última cotação válida é preservada e marcada como “desatualizada”; nunca é trocada por zero. Limites (429) ativam espera progressiva.'],
    ['Selos', '“Atrasada”: cotação com o atraso do plano (não é tempo real). “Mercado fechado”: último preço do pregão. “Desatualizada”: atualização falhou. “Indisponível”: nunca houve cotação válida.'],
  ] },
  { title: 'Cálculos', items: [
    ['Preço médio', 'Média ponderada das compras incluindo taxas e impostos. Vendas baixam o custo proporcionalmente (o preço médio das unidades restantes não muda) e o resultado realizado = valor líquido da venda − custo médio × quantidade.'],
    ['Saldo inicial com custo desconhecido', 'Quantidades sem histórico de compra entram sem preço médio. Lucro, rentabilidade e capital investido dessas unidades não são calculados até você informar o custo.'],
    ['Capital próprio', 'Aportes em caixa + compras com dinheiro novo + saldos iniciais com custo conhecido − saques. Reinvestimentos de dividendos não contam como aporte.'],
    ['Dividendos disponíveis', 'Proventos líquidos recebidos − valores reinvestidos − valores retirados.'],
    ['Rentabilidade', 'TWR (time-weighted) encadeia os registros diários do patrimônio neutralizando aportes e saques; XIRR (money-weighted) usa os fluxos de caixa. Sem histórico suficiente, nada é estimado.'],
    ['Dividend yield', 'DY 12m = soma dos valores por cota pagos nos últimos 12 meses ÷ cotação atual. Yield on cost = mesmo numerador ÷ preço médio.'],
    ['Aportes (rebalanceamento)', 'Patrimônio projetado = atual + aporte; valor ideal = projetado × meta; déficit = max(0, ideal − atual); aporte proporcional aos déficits. Quantidades arredondadas ao lote mínimo, taxas incluídas e o total nunca ultrapassa o disponível.'],
    ['Renda fixa', 'CDI/Selic pelas taxas diárias do BCB; prefixado (1+taxa)^(DU/252); IPCA+ pelo IPCA divulgado + juro real. IR regressivo (22,5% a 15%), IOF nos primeiros 30 dias; LCI/LCA isentas para pessoa física.'],
  ] },
  { title: 'Privacidade e segurança', items: [
    ['Isolamento', 'Cada usuário acessa somente os próprios dados (Row Level Security no banco). Chaves privadas das APIs ficam apenas no servidor.'],
    ['Dados no aparelho', 'Por padrão nenhum dado financeiro fica salvo no aparelho. O cache offline é opcional e é apagado ao sair.'],
    ['Aviso', 'O InvestControl é uma ferramenta de controle pessoal. As sugestões são cálculos matemáticos e não constituem recomendação de investimento.'],
  ] },
];

export default function Help() {
  return (
    <div className="space-y-4">
      <PageHeader title="Como funciona" subtitle="Fontes de dados, metodologias e limitações." />
      {SECTIONS.map((s) => (
        <Card key={s.title}><CardHeader title={s.title} /><CardBody className="space-y-3 pt-2">
          {s.items.map(([k, v]) => <div key={k}><p className="text-sm font-semibold">{k}</p><p className="text-sm text-muted">{v}</p></div>)}
        </CardBody></Card>
      ))}
    </div>
  );
}
