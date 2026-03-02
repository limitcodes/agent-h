type ChatComposerProps = {
  value: string;
  disabled: boolean;
  isStreaming: boolean;
  onChange: (value: string) => void;
  onSend: () => void | Promise<void>;
  onAbort: () => void | Promise<void>;
};

export function ChatComposer({
  value,
  disabled,
  isStreaming,
  onChange,
  onSend,
  onAbort,
}: ChatComposerProps) {
  return (
    <form
      className="composer-shell"
      onSubmit={(event) => {
        event.preventDefault();
        onSend();
      }}
    >
      <textarea
        className="composer-input"
        disabled={disabled}
        onChange={(event) => onChange(event.currentTarget.value)}
        placeholder="Ask pi to inspect files, write code, or explain the current workspace..."
        rows={4}
        value={value}
      />
      <div className="composer-actions">
        <button className="secondary-button" disabled={!isStreaming} onClick={onAbort} type="button">
          Abort
        </button>
        <button className="primary-button" disabled={disabled || !value.trim()} type="submit">
          Send
        </button>
      </div>
    </form>
  );
}
