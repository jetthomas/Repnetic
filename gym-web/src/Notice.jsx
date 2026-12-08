// The green line that says something worked, ErrorMsg's twin; renders nothing when there is no message
export default function Notice({ children }) {
  if (!children) return null;
  return (
    <p className="msg success" role="status">
      {children}
    </p>
  );
}
