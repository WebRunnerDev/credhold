/** The label of an action that changes during the work. All of them take up room, so the width stays. */
export function ChangingLabel({ labels, shown }: { labels: string[]; shown: string }) {
  return (
    <span className="grid justify-items-center *:col-start-1 *:row-start-1">
      {labels.map((label) => (
        <span key={label} className={label === shown ? undefined : "invisible"}>
          {label}
        </span>
      ))}
    </span>
  );
}
