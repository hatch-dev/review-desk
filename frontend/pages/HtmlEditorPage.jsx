import { useState } from "react"
import { useParams, useNavigate } from "react-router-dom"
import { useApp } from "../context/AppContext"

export default function HtmlEditorPage() {

  const { promotionId } = useParams()
  const navigate = useNavigate()
  const { uploadVersions } = useApp()

  const [htmlCode, setHtmlCode] = useState("")

  const handleSave = async () => {

    console.log("Saving HTML version") // debug

    const fd = new FormData()
    fd.append("promotionId", promotionId)
    fd.append("label", "HTML Version")
    fd.append("notes", "HTML creative")
    fd.append("fileType", "html")
    fd.append("htmlCode", htmlCode)

    await uploadVersions(fd)

    navigate(`/promotions/${promotionId}`)
  }

  return (
    <div style={{ padding: "20px" }}>

      <h2>HTML Editor</h2>

      <textarea
        style={{
          width: "100%",
          height: "300px",
          fontFamily: "monospace"
        }}
        value={htmlCode}
        onChange={(e) => setHtmlCode(e.target.value)}
      />

      <div style={{ marginTop: "10px" }}>
        <button className="btn" onClick={handleSave}>
          Save HTML
        </button>
      </div>

      <div style={{ marginTop: "20px" }}>
        <iframe
          title="preview"
          style={{ width: "100%", height: "400px" }}
          srcDoc={htmlCode}
        />
      </div>

    </div>
  )
}