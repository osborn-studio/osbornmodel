import { assertEntitled } from '@/lib/auth-server';
import { consumeRunRateLimit } from '@/lib/runs/server';
import { recordUsageEvent } from '@/lib/activity-server';
import { createQualityHandler } from '@/lib/earnings-quality/http';

export const runtime='nodejs';
export const dynamic='force-dynamic';
export const maxDuration=30;
export const POST=createQualityHandler({
 authorize:()=>assertEntitled('skill','finance.earnings-interpretation'),
 consumeRate:(userId)=>consumeRunRateLimit(userId,'submit'),
 record:(userId)=>recordUsageEvent(userId,{event_kind:'feature_request',route:'/api/finance/earnings-quality',http_method:'POST',resource_type:'skill',resource_id:'finance.earnings-interpretation'}),
});
