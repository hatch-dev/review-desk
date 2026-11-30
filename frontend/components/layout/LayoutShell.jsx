import { useState } from "react";
import { Topbar } from "./Topbar";
import { Sidebar } from "./Sidebar";
import { FeedbackWidget } from "./FeedbackWidget";

export function LayoutShell({ children }) {
 const [isSidebarOpen, setIsSidebarOpen] = useState(false);
  return (
    <div className="shell">
      
      <Topbar setIsSidebarOpen={setIsSidebarOpen} />

      <div className="workspace">
       <Sidebar
          isOpen={isSidebarOpen}
          setIsOpen={setIsSidebarOpen}
        />
     <main className="main">{children}</main>
      </div>

      <FeedbackWidget />
    </div>
  );
}