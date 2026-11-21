/** The chat page's script: the look of prose, the view's own styles, and the view. */

import "@prose-ui/style/prose-ui.css";
import "../view.css";
import "./chat.css";

import { mount } from "../common.tsx";
import { ChatView } from "./Chat.tsx";

mount(<ChatView />);
