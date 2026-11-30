import { useState, useEffect } from "react";
import { useApp } from "../context/AppContext";
import Modal from "../components/Modal";
import Icon from "../components/Icon";
import DataTable, { RowActionsMenu } from "../components/DataTable";
import { confirmDelete, successAlert } from "../utils/alerts";

export default function TypesPage() {
  const { state, loadTypes, loadPromotions, deleteType } = useApp();
  const [modal,   setModal]   = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    Promise.all([loadTypes(), loadPromotions()])
      .catch(console.error)
      .finally(() => setLoading(false));
  }, []);

  const handleDelete = async (typeId) => {
  const type  = state.promotionTypes.find((t) => t.id === typeId);
  const usage = state.promotions.filter((p) => p.type === typeId).length;
  if (!type) return;
  if (usage > 0) {
    window.alert("This type is used by promotions. Move or delete those first.");
    return;
  }
  if (!(await confirmDelete(`Delete promotion type "${type.name}"?`))) return;
  try {
    await deleteType(typeId);
    successAlert("Type deleted!", `"${type.name}" has been removed.`);
  } catch (e) {
    alert(e.message);
  }
};

  if (loading) return <div className="empty">Loading types…</div>;

  return (
    <>
      <section className="page-head">
        <div>
          <h1>Promotion Types</h1>
          <p className="muted">Manage the campaign categories admins choose when creating promotions.</p>
        </div>
        <button className="btn" onClick={() => setModal({ type: "type" })}>
          <Icon name="plus" /> Type
        </button>
      </section>

      <DataTable
        columns={[
          {
            key: "name",
            header: "Type Name",
            render: (t) => (
              <>
                <div className="row-title">{t.name}</div>
                {t.description && <div className="row-sub">{t.description}</div>}
              </>
            ),
          },
          {
            key: "usage",
            header: "Promotions",
            render: (t) => state.promotions.filter((p) => p.type === t.id).length,
          },
          {
            key: "options",
            header: "Actions",
            render: (t) => (
              <RowActionsMenu
                onEdit={() => setModal({ type: "type", context: { id: t.id } })}
                onDelete={() => handleDelete(t.id)}
              />
            ),
          },
        ]}
        data={state.promotionTypes}
        itemLabel="types"
        emptyMessage="No promotion types yet."
      />

      {modal && (
        <Modal
          type={modal.type}
          context={modal.context || {}}
          onClose={() => { setModal(null); loadTypes(); }}
        />
      )}
    </>
  );
}
