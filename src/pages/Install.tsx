import { useEffect, useState } from 'react';
import { CheckCircle2, MoreVertical, PlusSquare, Share, Smartphone } from 'lucide-react';
import { Card, CardBody, CardHeader } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Alert } from '@/components/ui/misc';
import { PageHeader } from '@/components/common';
import { isIOS, isStandalone } from '@/lib/pwa';

interface BIPEvent extends Event { prompt: () => Promise<void>; userChoice: Promise<{ outcome: string }> }

export default function Install() {
  const [prompt, setPrompt] = useState<BIPEvent | null>(null);
  useEffect(() => {
    const h = (e: Event) => { e.preventDefault(); setPrompt(e as BIPEvent); };
    window.addEventListener('beforeinstallprompt', h);
    return () => window.removeEventListener('beforeinstallprompt', h);
  }, []);
  const standalone = isStandalone();
  return (
    <div className="space-y-4">
      <PageHeader title="Instalar o app" subtitle="Use o InvestControl como um aplicativo na tela de início." />
      {standalone && <Alert tone="gain" icon={<CheckCircle2 className="h-4 w-4" />}>O app já está instalado e aberto em modo de aplicativo.</Alert>}
      <Card>
        <CardHeader title="iPhone e iPad (Safari)" subtitle={isIOS() ? 'Você está em um dispositivo Apple' : undefined} />
        <CardBody className="space-y-3 text-sm">
          <ol className="space-y-3">
            <li className="flex gap-3"><span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-brand-500/15 font-bold text-brand-700 dark:text-brand-300">1</span><span>Abra o endereço do InvestControl no <strong>Safari</strong> (no iOS 16.4+ também funciona pelo Chrome/Edge).</span></li>
            <li className="flex gap-3"><span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-brand-500/15 font-bold text-brand-700 dark:text-brand-300">2</span><span>Toque em <Share className="inline h-4 w-4" /> <strong>Compartilhar</strong> na barra inferior (ou no menu “…”).</span></li>
            <li className="flex gap-3"><span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-brand-500/15 font-bold text-brand-700 dark:text-brand-300">3</span><span>Role e toque em <PlusSquare className="inline h-4 w-4" /> <strong>Adicionar à Tela de Início</strong>. Mantenha “Abrir como app da Web” ativado.</span></li>
            <li className="flex gap-3"><span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-brand-500/15 font-bold text-brand-700 dark:text-brand-300">4</span><span>Toque em <strong>Adicionar</strong>. O ícone aparece na tela de início e o app abre em tela cheia.</span></li>
          </ol>
          <Alert tone="info">Notificações push no iPhone exigem iOS 16.4 ou superior e o app instalado na tela de início. Depois de instalar, ative-as em Configurações › Notificações.</Alert>
        </CardBody>
      </Card>
      <Card>
        <CardHeader title="Android e computador (Chrome/Edge)" />
        <CardBody className="space-y-3 text-sm">
          {prompt ? <Button onClick={async () => { await prompt.prompt(); setPrompt(null); }}><Smartphone className="h-4 w-4" />Instalar agora</Button>
            : <p>Abra o menu do navegador (<MoreVertical className="inline h-4 w-4" />) e escolha <strong>Instalar app</strong> ou <strong>Adicionar à tela inicial</strong>. No computador, use o ícone de instalação na barra de endereço.</p>}
        </CardBody>
      </Card>
      <p className="text-xs text-muted">O app atualiza sozinho quando uma nova versão é publicada. Sem internet, ele abre normalmente e mostra os últimos dados disponíveis se o cache offline estiver habilitado em Configurações › Privacidade.</p>
    </div>
  );
}
