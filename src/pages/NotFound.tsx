import { Link } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/misc';

export default function NotFound() {
  return <EmptyState title="Página não encontrada" description="O endereço acessado não existe." action={<Button asChild><Link to="/">Ir para o início</Link></Button>} />;
}
