import { useTranslation } from 'react-i18next';
import { Badge } from '@/components/ui/badge';

export const PLAN_TONE = { enterprise: 'admin', pro: 'primary', basic: 'neutral' } as const;
export function PlanBadge({ plan }: { plan: string }) {
  const { t } = useTranslation();
  return <Badge tone={PLAN_TONE[plan as keyof typeof PLAN_TONE] ?? 'neutral'}>{t(`admin.plan.${plan}`, { defaultValue: plan })}</Badge>;
}
