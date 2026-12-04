export function seoulStamp(date = new Date()) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-US', {
      timeZone: 'Asia/Seoul',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hourCycle: 'h23',
    })
      .formatToParts(date)
      .filter((part) => part.type !== 'literal')
      .map((part) => [part.type, part.value]),
  );
  const hour = parts.hour === '24' ? '00' : parts.hour;
  const dateKey = `${parts.year}${parts.month}${parts.day}`;
  return {
    date: dateKey,
    iso: `${parts.year}-${parts.month}-${parts.day}T${hour}:${parts.minute}:${parts.second}+09:00`,
  };
}
