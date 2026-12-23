import {createRoot} from 'react-dom/client';
import {Workspace} from '../../web/workspace';
import './workspace.css';

createRoot(document.getElementById('root')!).render(<Workspace desktop />);
