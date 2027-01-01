import type { Symbol } from "../../services/schemas";

interface Props {
  symbolInfo: Symbol | undefined;
}

export function MarketClosedBanner({ symbolInfo: _symbolInfo }: Props) {
  // Disabled to prevent unwanted UI layout shift / jitter
  return null;
}
