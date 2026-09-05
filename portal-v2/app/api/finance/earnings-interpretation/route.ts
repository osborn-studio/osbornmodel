import { factRoutes } from '@/lib/finance-kernels/financial-facts/routes';
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const { GET, POST } = factRoutes('finance.earnings-interpretation');
