import { useQuery } from '@tanstack/react-query';
import type { Market } from '../../../api';
import { SearchSelect, WarningMark } from '../../../components';
import { checkTexts, findRecordedCoins, noCoinText } from '../helpers';
import { coinsQuery } from '../queries';

interface Props {
  markets: Market[];
  base: string;
  onChange: (base: string) => void;
}

/** A coin among the recorded ones. Nothing starts recording here. */
export function CoinPicker({ markets, base, onChange }: Props) {
  const { data: chosen } = useQuery(coinsQuery);
  const failedCheck = chosen ? checkTexts(chosen) : null;
  return (
    <SearchSelect
      label="Coin"
      value={base}
      placeholder="Choose a coin"
      search={(text) => findRecordedCoins(markets, chosen?.coins ?? [], text)}
      empty={noCoinText(markets, chosen?.coins)}
      onChoose={onChange}
      note={failedCheck ?? undefined}
      mark={failedCheck && <WarningMark tone="error" text={failedCheck} />}
    />
  );
}
