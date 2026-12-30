import React, { useEffect, useState } from 'react';
import { useServices } from '../../contexts/ServicesContext';
import { useAuth } from '../../contexts/AuthContext';
import { MobileProjectPopup } from '../media/MobileProjectPopup';

/** Full notes are requested only after the viewer explicitly opens details. */
export function ExploreProjectPopup(props: React.ComponentProps<typeof MobileProjectPopup>) {
  const { projects } = useServices();
  const { loginSession } = useAuth();
  const [description, setDescription] = useState<{ id: string; service: typeof projects; session: object; text: string }>();
  useEffect(() => {
    let current = true;
    void projects.getProject(props.project.id).then(project => {
      if (current) setDescription({ id: props.project.id, service: projects, session: loginSession, text: project.summary });
    }, () => {
      if (current) setDescription({ id: props.project.id, service: projects, session: loginSession, text: 'Description could not be loaded. Open the project to try again.' });
    });
    return () => { current = false; };
  }, [projects, props.project.id, loginSession]);
  const summary = description?.id === props.project.id && description.service === projects && description.session === loginSession
    ? description.text : 'Loading description…';
  return <MobileProjectPopup {...props} project={{ ...props.project, summary }} />;
}
