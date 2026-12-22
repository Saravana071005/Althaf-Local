import React from 'react';
import { Utensils } from 'lucide-react';

export default function EmptyState({ icon: Icon = Utensils, title, description, action }) {
  return (
    <div className="empty-state">
      <div className="empty-state__icon">
        <Icon size={26} />
      </div>
      <h3 className="empty-state__title">{title}</h3>
      {description ? <p className="empty-state__desc">{description}</p> : null}
      {action ? <div>{action}</div> : null}
    </div>
  );
}
